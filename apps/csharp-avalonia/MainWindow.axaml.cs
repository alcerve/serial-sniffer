// Ventana principal de la aplicación: gestiona la conexión serie, el modo simulación,
// la lista de tramas, los filtros y la barra de estado.

using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.Globalization;
using System.IO;
using System.IO.Ports;
using System.Linq;
using System.Text;
using Avalonia.Controls;
using Avalonia.Controls.Primitives;
using Avalonia.Interactivity;
using Avalonia.Media;
using Avalonia.Platform.Storage;
using Avalonia.Threading;
using Avalonia.VisualTree;
using SerialFrameSniffer.Models;
using SerialFrameSniffer.Services;

namespace SerialFrameSniffer;

public partial class MainWindow : Window
{
    // Colores de acento usados en la barra de estado:
    // verde = conectado, gris = desconectado, ámbar = aviso/simulación, gris claro = texto atenuado.
    private static readonly IBrush Green = new SolidColorBrush(Color.Parse("#6EE7B7"));
    private static readonly IBrush Gray = new SolidColorBrush(Color.Parse("#6B7280"));
    private static readonly IBrush Amber = new SolidColorBrush(Color.Parse("#FBBF24"));
    private static readonly IBrush MutedText = new SolidColorBrush(Color.Parse("#C9C9C9"));

    // Servicio de puerto serie real y servicio de simulación.
    private readonly SerialPortService _serial;
    private readonly SimulationService _simulation;

    // Lista maestra con todas las tramas capturadas y colección observable con las
    // visibles (tras aplicar filtro y búsqueda), que es la que se enlaza al ListBox.
    private readonly List<FrameRecord> _allFrames = new();
    private readonly ObservableCollection<FrameRecord> _visibleFrames = new();

    // Estado de la interfaz.
    private bool _simulationOn;        // Si el modo simulación está activo.
    private bool _suppressSimToggle;   // Evita realimentación al cambiar el CheckBox de simulación por código.
    private bool _paused;              // Si la visualización de tramas está pausada.
    private bool _autoScroll = true;   // Si la lista debe seguir al final automáticamente.
    private long _bytesRx;             // Bytes recibidos (RX) acumulados.
    private long _bytesTx;             // Bytes enviados (TX) acumulados.
    private long _frameCount;          // Número total de tramas capturadas.
    private ScrollViewer? _scrollViewer; // Visor de scroll interno del ListBox.

    public MainWindow()
    {
        // Carga el XAML (MainWindow.axaml) y conecta los controles con nombre.
        InitializeComponent();

        // Crea el servicio serie con delimitador '\n' y un silencio de 50 ms para cerrar tramas.
        _serial = new SerialPortService(new byte[] { (byte)'\n' }, 50);
        _serial.FrameReceived += OnFrameReceived;   // Suscribe el evento de trama recibida.
        _serial.ErrorOccurred += OnError;           // Suscribe el evento de error.

        // Crea el servicio de simulación y suscribe su evento de trama.
        _simulation = new SimulationService();
        _simulation.FrameReceived += OnFrameReceived;

        // Enlaza la colección observable de tramas visibles al ListBox.
        FrameList.ItemsSource = _visibleFrames;

        // Rellena la lista de puertos disponibles del sistema.
        InitializePortList();

        // Configura los desplegables de parámetros y sus valores por defecto.
        BaudCombo.ItemsSource = new[] { "9600", "19200", "38400", "57600", "115200", "230400" };
        BaudCombo.SelectedIndex = 4; // 115200 por defecto.
        DataBitsCombo.ItemsSource = new[] { "7", "8" };
        DataBitsCombo.SelectedIndex = 1; // 8 bits por defecto.
        ParityCombo.ItemsSource = new[] { "Ninguna", "Par", "Impar" };
        ParityCombo.SelectedIndex = 0; // Ninguna por defecto.
        StopBitsCombo.ItemsSource = new[] { "1", "2" };
        StopBitsCombo.SelectedIndex = 0; // 1 bit de parada por defecto.
        FlowCombo.ItemsSource = new[] { "Ninguno", "RTS-CTS", "XON-XOFF" };
        FlowCombo.SelectedIndex = 0; // Sin control de flujo por defecto.
        DirectionFilterCombo.ItemsSource = new[] { "Todo", "Solo TX", "Solo RX" };
        DirectionFilterCombo.SelectedIndex = 0; // Mostrar todo por defecto.

        // Al abrirse la ventana, localiza el ScrollViewer del ListBox para el auto-scroll.
        Opened += OnOpened;
        // Al cerrarse, libera los servicios (puerto serie y temporizador de simulación).
        Closing += (_, _) => DisposeServices();

        // Inicializa los contadores de la barra de estado.
        UpdateCounters();
    }

    // Libera los recursos de los servicios.
    private void DisposeServices()
    {
        _serial.Dispose();
        _simulation.Dispose();
    }

    // Al abrir la ventana busca el ScrollViewer interno del ListBox.
    private void OnOpened(object? sender, EventArgs e)
    {
        _scrollViewer = FrameList.FindDescendantOfType<ScrollViewer>();
    }

    // ---------------------------------------------------------------- puertos

    // Rellena el desplegable con los puertos serie disponibles, conservando la selección previa.
    private void InitializePortList()
    {
        string selected = PortCombo.SelectedItem as string ?? string.Empty;
        var ports = SerialPort.GetPortNames()                          // Obtiene los puertos del sistema.
            .OrderBy(p => p, StringComparer.OrdinalIgnoreCase)         // Ordena por nombre, sin distinguir mayúsculas.
            .ToList();

        PortCombo.ItemsSource = ports;                                  // Asigna la lista al desplegable.
        if (ports.Count > 0)
        {
            // Restaura la selección anterior si sigue existiendo; si no, selecciona el primero.
            PortCombo.SelectedIndex = ports.Contains(selected) ? ports.IndexOf(selected) : 0;
        }
    }

    // Se dispara al pulsar "Refrescar": vuelve a leer los puertos disponibles.
    private void OnRefreshPorts(object? sender, RoutedEventArgs e) => InitializePortList();

    // ---------------------------------------------------------------- conexión

    // Alterna entre conectar y desconectar el puerto serie.
    private void OnConnectClick(object? sender, RoutedEventArgs e)
    {
        // Si ya está conectado, cierra el puerto y vuelve al estado desconectado.
        if (_serial.IsOpen)
        {
            _serial.Close();
            SetDisconnectedStatus();
            UpdateControlState();
            return;
        }

        string port = PortCombo.SelectedItem as string ?? string.Empty;
        if (string.IsNullOrEmpty(port))
        {
            // Sin puerto seleccionado: avisa y no hace nada.
            SetTransientStatus("Seleccione un puerto");
            return;
        }

        // Si la simulación estaba activa, la detiene antes de conectar el puerto real.
        if (_simulationOn)
        {
            _suppressSimToggle = true;               // Evita que el manejador del CheckBox actúe.
            SimulationToggle.IsChecked = false;      // Desmarca el interruptor de simulación.
            _suppressSimToggle = false;
            _simulationOn = false;                   // Marca la simulación como inactiva.
            _simulation.Stop();                      // Detiene el temporizador de simulación.
        }

        // Lee los parámetros seleccionados en los desplegables.
        int baud = int.Parse(BaudCombo.SelectedItem as string ?? "115200", CultureInfo.InvariantCulture);
        int dataBits = int.Parse(DataBitsCombo.SelectedItem as string ?? "8", CultureInfo.InvariantCulture);
        Parity parity = ParseParity(ParityCombo.SelectedItem as string ?? "Ninguna");
        StopBits stopBits = ParseStopBits(StopBitsCombo.SelectedItem as string ?? "1");
        Handshake handshake = ParseHandshake(FlowCombo.SelectedItem as string ?? "Ninguno");

        try
        {
            _serial.Open(port, baud, dataBits, parity, stopBits, handshake);
            SetConnectedStatus(port, baud);
        }
        catch (Exception ex)
        {
            // Si falla la apertura, cierra y muestra el error.
            _serial.Close();
            SetDisconnectedStatus();
            SetTransientStatus("Error al conectar: " + ex.Message);
        }

        UpdateControlState();
    }

    // Se dispara al marcar/desmarcar el interruptor de simulación.
    private void OnSimulationChanged(object? sender, RoutedEventArgs e)
    {
        // Ignora si el cambio proviene del código (no del usuario).
        if (_suppressSimToggle)
        {
            return;
        }

        SetSimulation(SimulationToggle.IsChecked == true);
    }

    // Activa o desactiva el modo simulación.
    private void SetSimulation(bool on)
    {
        if (_simulationOn == on)
        {
            return; // Sin cambio de estado.
        }

        _simulationOn = on;
        if (on)
        {
            // Al activar la simulación, cierra el puerto real si estuviera abierto.
            if (_serial.IsOpen)
            {
                _serial.Close();
            }

            _simulation.Start();
            SetSimulationStatus();
        }
        else
        {
            _simulation.Stop();
            SetDisconnectedStatus();
        }

        UpdateControlState();
    }

    // Ajusta la habilitación de controles según el estado (conectado / simulación / desconectado).
    private void UpdateControlState()
    {
        bool connected = _serial.IsOpen;
        bool sim = _simulationOn;

        // Los parámetros del puerto solo se editan cuando no hay conexión ni simulación.
        bool portEditable = !connected && !sim;
        PortCombo.IsEnabled = portEditable;
        RefreshPortsButton.IsEnabled = portEditable;
        BaudCombo.IsEnabled = portEditable;
        DataBitsCombo.IsEnabled = portEditable;
        ParityCombo.IsEnabled = portEditable;
        StopBitsCombo.IsEnabled = portEditable;
        FlowCombo.IsEnabled = portEditable;

        ConnectButton.IsEnabled = !sim;               // No se puede conectar en modo simulación.
        SimulationToggle.IsEnabled = !connected;      // No se puede activar simulación con puerto conectado.
        ConnectButton.Content = connected ? "Desconectar" : "Conectar";
    }

    // ---------------------------------------------------------------- tramas

    // Recibe una trama (del puerto real o de la simulación) en un hilo secundario
    // y la encola en el hilo de interfaz para poder tocar los controles.
    private void OnFrameReceived(object? sender, FrameEventArgs e)
    {
        Dispatcher.UIThread.Post(() => AddFrame(e.Data, e.Direction));
    }

    // Añade una trama a las listas y actualiza los contadores. Debe ejecutarse en el hilo de UI.
    private void AddFrame(byte[] data, string direction)
    {
        // Acumula los bytes según la dirección de la trama.
        if (direction == "TX")
        {
            _bytesTx += data.Length;
        }
        else
        {
            _bytesRx += data.Length;
        }

        _frameCount++;                                                        // Incrementa el número de tramas.
        var record = FrameRecord.Create((int)_frameCount, DateTime.Now, direction, data); // Crea el registro.
        _allFrames.Add(record);                                               // Lo añade a la lista maestra.

        // Solo se muestra si no está pausado y la trama supera el filtro/búsqueda.
        if (!_paused && MatchesFilter(record))
        {
            _visibleFrames.Add(record);
            RequestAutoScroll();
        }

        UpdateCounters();
    }

    // Programa el desplazamiento automático al final de la lista (en el hilo de UI).
    private void RequestAutoScroll()
    {
        Dispatcher.UIThread.Post(() =>
        {
            if (_scrollViewer == null || !_autoScroll)
            {
                return;
            }

            // Sigue el final de la lista salvo que el usuario haya subido manualmente.
            double bottomDistance = _scrollViewer.Extent.Height - _scrollViewer.Viewport.Height - _scrollViewer.Offset.Y;
            if (bottomDistance < 24)
            {
                _scrollViewer.ScrollToEnd();
            }
            else
            {
                _autoScroll = false; // El usuario ha subido: se desactiva el auto-scroll.
            }
        }, DispatcherPriority.Background);
    }

    // Decide si una trama debe mostrarse según el filtro de dirección y la búsqueda.
    private bool MatchesFilter(FrameRecord record)
    {
        int dirIndex = DirectionFilterCombo.SelectedIndex; // 0 = Todo, 1 = Solo TX, 2 = Solo RX.
        if (dirIndex == 1 && !record.IsTx)
        {
            return false; // Filtro "Solo TX" y la trama es RX.
        }

        if (dirIndex == 2 && record.IsTx)
        {
            return false; // Filtro "Solo RX" y la trama es TX.
        }

        string query = (SearchBox.Text ?? string.Empty).Trim(); // Texto de búsqueda sin espacios.
        if (query.Length == 0)
        {
            return true; // Sin búsqueda: pasa el filtro.
        }

        // Coincide si el texto aparece en el hex o en el ASCII (sin distinguir mayúsculas).
        return record.Hex.Contains(query, StringComparison.OrdinalIgnoreCase)
            || record.Ascii.Contains(query, StringComparison.OrdinalIgnoreCase);
    }

    // Reconstruye la lista visible a partir de la lista maestra aplicando el filtro actual.
    private void RebuildVisible()
    {
        _visibleFrames.Clear();
        foreach (var frame in _allFrames)
        {
            if (MatchesFilter(frame))
            {
                _visibleFrames.Add(frame);
            }
        }

        if (_visibleFrames.Count > 0)
        {
            _autoScroll = true;      // Vuelve a activar el auto-scroll tras reconstruir.
            RequestAutoScroll();
        }
    }

    // Se dispara al cambiar el filtro de dirección.
    private void OnFilterChanged(object? sender, SelectionChangedEventArgs e)
    {
        if (_allFrames.Count == 0)
        {
            return; // No hay tramas todavía: no hace falta reconstruir.
        }

        RebuildVisible();
    }

    // Se dispara al escribir en el campo de búsqueda.
    private void OnSearchChanged(object? sender, TextChangedEventArgs e)
    {
        RebuildVisible();
    }

    // ---------------------------------------------------------------- controles

    // Alterna entre pausar y reanudar la visualización de tramas.
    private void OnPauseClick(object? sender, RoutedEventArgs e)
    {
        _paused = !_paused;
        PauseButton.Content = _paused ? "Reanudar" : "Pausar"; // Cambia el texto del botón.

        // Al reanudar, reconstruye la vista con todo lo capturado durante la pausa.
        if (!_paused)
        {
            RebuildVisible();
        }
    }

    // Limpia todas las tramas y reinicia los contadores.
    private void OnClearClick(object? sender, RoutedEventArgs e)
    {
        _allFrames.Clear();
        _visibleFrames.Clear();
        _bytesRx = 0;
        _bytesTx = 0;
        _frameCount = 0;
        _autoScroll = true;      // Reactiva el auto-scroll al quedar la lista vacía.
        UpdateCounters();
    }

    // Guarda la captura en un fichero CSV/texto elegido por el usuario.
    private async void OnSaveClick(object? sender, RoutedEventArgs e)
    {
        var topLevel = TopLevel.GetTopLevel(this); // Nivel superior (ventana) para el diálogo.
        if (topLevel == null)
        {
            return;
        }

        // Muestra el diálogo de guardar y espera la elección del usuario.
        var file = await topLevel.StorageProvider.SaveFilePickerAsync(new FilePickerSaveOptions
        {
            Title = "Guardar captura",
            SuggestedFileName = "captura.csv",
            DefaultExtension = "csv",
            FileTypeChoices = new[]
            {
                new FilePickerFileType("CSV") { Patterns = new[] { "*.csv" } },
                new FilePickerFileType("Texto plano") { Patterns = new[] { "*.txt" } },
                new FilePickerFileType("Todos los archivos") { Patterns = new[] { "*" } },
            },
        });

        if (file == null)
        {
            return; // El usuario canceló el diálogo.
        }

        try
        {
            // Escribe la cabecera y cada trama en formato delimitado por ';'.
            await using var stream = await file.OpenWriteAsync();
            using var writer = new StreamWriter(stream, new UTF8Encoding(false));
            writer.WriteLine("#;Hora;Dir;Longitud;Hexadecimal;ASCII");
            foreach (var frame in _allFrames)
            {
                writer.WriteLine(CsvLine(frame.Index, frame.TimeText, frame.Direction, frame.Length, frame.Hex, frame.Ascii));
            }
        }
        catch (Exception ex)
        {
            SetTransientStatus("Error al guardar: " + ex.Message);
        }
    }

    // Une una serie de valores en una línea CSV, escapando los que contengan ';' o comillas.
    private static string CsvLine(params object[] values)
    {
        return string.Join(";", values.Select(v => Quote(v?.ToString() ?? string.Empty)));
    }

    // Escapa un valor CSV: lo rodea de comillas si contiene ';' o '"'.
    private static string Quote(string s)
    {
        return s.Contains(';') || s.Contains('"')
            ? "\"" + s.Replace("\"", "\"\"") + "\""
            : s;
    }

    // Envía el contenido del campo de envío (por el puerto real o como trama TX en simulación).
    private void OnSendClick(object? sender, RoutedEventArgs e)
    {
        byte[] data = ParseSendData(SendBox.Text ?? string.Empty); // Interpreta el texto como bytes.
        if (data.Length == 0)
        {
            return; // Nada que enviar.
        }

        if (_simulationOn)
        {
            AddFrame(data, "TX");    // En simulación, añade la trama TX directamente a la vista.
        }
        else if (_serial.IsOpen)
        {
            _serial.Send(data);      // En puerto real, escribe y registra la trama TX.
        }
        else
        {
            SetTransientStatus("No hay conexión activa (use Simulación o Conectar)");
        }

        SendBox.Text = string.Empty; // Vacía el campo tras enviar.
    }

    // Convierte el texto introducido en bytes: hexadecimal si parece hex, y si no, ASCII.
    private static byte[] ParseSendData(string text)
    {
        string trimmed = text.Trim(); // Quita los espacios de los extremos.
        if (trimmed.Length == 0)
        {
            return Array.Empty<byte>(); // Texto vacío: sin bytes.
        }

        var parts = trimmed.Split(' ', StringSplitOptions.RemoveEmptyEntries); // Divide por espacios.
        var cleaned = parts.Select(p => p.StartsWith("0x", StringComparison.OrdinalIgnoreCase) ? p[2..] : p).ToArray(); // Quita prefijos "0x".

        // true si todos los tokens son pares hex exactos (ej: "01 03 0A").
        bool allPairHex = cleaned.All(p => p.Length == 2 && IsHexPair(p));
        // true si es una única cadena hex de longitud par (ej: "01030A").
        bool singleEvenHex = cleaned.Length == 1
            && cleaned[0].Length >= 2
            && cleaned[0].Length % 2 == 0
            && IsHexString(cleaned[0]);

        if (allPairHex)
        {
            return cleaned.Select(p => Convert.ToByte(p, 16)).ToArray();
        }

        if (singleEvenHex)
        {
            var bytes = new List<byte>();
            string s = cleaned[0];
            for (int i = 0; i < s.Length; i += 2)
            {
                bytes.Add(Convert.ToByte(s.Substring(i, 2), 16)); // Cada par de dígitos hex → byte.
            }

            return bytes.ToArray();
        }

        return Encoding.ASCII.GetBytes(trimmed); // En caso contrario, se envía como texto ASCII.
    }

    // true si la cadena son exactamente 2 dígitos hexadecimales.
    private static bool IsHexPair(string s) => s.Length == 2 && IsHexString(s);

    // true si todos los caracteres de la cadena son dígitos hexadecimales.
    private static bool IsHexString(string s) => s.All(c => Uri.IsHexDigit(c));

    // Traduce el texto del desplegable de paridad al enum correspondiente.
    private static Parity ParseParity(string s) => s switch
    {
        "Par" => Parity.Even,
        "Impar" => Parity.Odd,
        _ => Parity.None,
    };

    // Traduce el texto del desplegable de bits de parada.
    private static StopBits ParseStopBits(string s) => s == "2" ? StopBits.Two : StopBits.One;

    // Traduce el texto del desplegable de control de flujo.
    private static Handshake ParseHandshake(string s) => s switch
    {
        "RTS-CTS" => Handshake.RequestToSend,
        "XON-XOFF" => Handshake.XOnXOff,
        _ => Handshake.None,
    };

    // ---------------------------------------------------------------- estado

    // Actualiza los textos de los contadores de la barra de estado.
    private void UpdateCounters()
    {
        RxCounter.Text = $"RX: {_bytesRx} bytes";
        TxCounter.Text = $"TX: {_bytesTx} bytes";
        FrameCounter.Text = $"Tramas: {_frameCount}";
    }

    // Pone la barra de estado en "Desconectado".
    private void SetDisconnectedStatus()
    {
        StatusText.Text = "Desconectado";
        StatusText.Foreground = MutedText;
        StatusDot.Background = Gray;
    }

    // Pone la barra de estado en "Simulación activa".
    private void SetSimulationStatus()
    {
        StatusText.Text = "Simulación activa";
        StatusText.Foreground = Amber;
        StatusDot.Background = Amber;
    }

    // Pone la barra de estado en "Conectado" indicando el puerto y los baudios.
    private void SetConnectedStatus(string port, int baud)
    {
        StatusText.Text = $"Conectado — {port} @ {baud}";
        StatusText.Foreground = Green;
        StatusDot.Background = Green;
    }

    // Muestra un mensaje temporal (aviso o error) en la barra de estado.
    private void SetTransientStatus(string message)
    {
        StatusText.Text = message;
        StatusText.Foreground = Amber;
        StatusDot.Background = Amber;
    }

    // Recibe un error de los servicios y lo muestra en el hilo de interfaz.
    private void OnError(object? sender, Exception ex)
    {
        Dispatcher.UIThread.Post(() => SetTransientStatus("Error: " + ex.Message));
    }
}
