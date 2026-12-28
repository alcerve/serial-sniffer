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
    private static readonly IBrush Green = new SolidColorBrush(Color.Parse("#6EE7B7"));
    private static readonly IBrush Gray = new SolidColorBrush(Color.Parse("#6B7280"));
    private static readonly IBrush Amber = new SolidColorBrush(Color.Parse("#FBBF24"));
    private static readonly IBrush MutedText = new SolidColorBrush(Color.Parse("#C9C9C9"));

    private readonly SerialPortService _serial;
    private readonly SimulationService _simulation;
    private readonly List<FrameRecord> _allFrames = new();
    private readonly ObservableCollection<FrameRecord> _visibleFrames = new();

    private bool _simulationOn;
    private bool _suppressSimToggle;
    private bool _paused;
    private bool _autoScroll = true;
    private long _bytesRx;
    private long _bytesTx;
    private long _frameCount;
    private ScrollViewer? _scrollViewer;

    public MainWindow()
    {
        InitializeComponent();

        _serial = new SerialPortService(new byte[] { (byte)'\n' }, 50);
        _serial.FrameReceived += OnFrameReceived;
        _serial.ErrorOccurred += OnError;

        _simulation = new SimulationService();
        _simulation.FrameReceived += OnFrameReceived;

        FrameList.ItemsSource = _visibleFrames;

        InitializePortList();
        BaudCombo.ItemsSource = new[] { "9600", "19200", "38400", "57600", "115200", "230400" };
        BaudCombo.SelectedIndex = 4;
        DataBitsCombo.ItemsSource = new[] { "7", "8" };
        DataBitsCombo.SelectedIndex = 1;
        ParityCombo.ItemsSource = new[] { "Ninguna", "Par", "Impar" };
        ParityCombo.SelectedIndex = 0;
        StopBitsCombo.ItemsSource = new[] { "1", "2" };
        StopBitsCombo.SelectedIndex = 0;
        FlowCombo.ItemsSource = new[] { "Ninguno", "RTS-CTS", "XON-XOFF" };
        FlowCombo.SelectedIndex = 0;
        DirectionFilterCombo.ItemsSource = new[] { "Todo", "Solo TX", "Solo RX" };
        DirectionFilterCombo.SelectedIndex = 0;

        Opened += OnOpened;
        Closing += (_, _) => DisposeServices();

        UpdateCounters();
    }

    private void DisposeServices()
    {
        _serial.Dispose();
        _simulation.Dispose();
    }

    private void OnOpened(object? sender, EventArgs e)
    {
        _scrollViewer = FrameList.FindDescendantOfType<ScrollViewer>();
    }

    // ---------------------------------------------------------------- ports

    private void InitializePortList()
    {
        string selected = PortCombo.SelectedItem as string ?? string.Empty;
        var ports = SerialPort.GetPortNames()
            .OrderBy(p => p, StringComparer.OrdinalIgnoreCase)
            .ToList();

        PortCombo.ItemsSource = ports;
        if (ports.Count > 0)
        {
            PortCombo.SelectedIndex = ports.Contains(selected) ? ports.IndexOf(selected) : 0;
        }
    }

    private void OnRefreshPorts(object? sender, RoutedEventArgs e) => InitializePortList();

    // ---------------------------------------------------------------- connect

    private void OnConnectClick(object? sender, RoutedEventArgs e)
    {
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
            SetTransientStatus("Seleccione un puerto");
            return;
        }

        if (_simulationOn)
        {
            _suppressSimToggle = true;
            SimulationToggle.IsChecked = false;
            _suppressSimToggle = false;
            _simulationOn = false;
            _simulation.Stop();
        }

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
            _serial.Close();
            SetDisconnectedStatus();
            SetTransientStatus("Error al conectar: " + ex.Message);
        }

        UpdateControlState();
    }

    private void OnSimulationChanged(object? sender, RoutedEventArgs e)
    {
        if (_suppressSimToggle)
        {
            return;
        }

        SetSimulation(SimulationToggle.IsChecked == true);
    }

    private void SetSimulation(bool on)
    {
        if (_simulationOn == on)
        {
            return;
        }

        _simulationOn = on;
        if (on)
        {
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

    private void UpdateControlState()
    {
        bool connected = _serial.IsOpen;
        bool sim = _simulationOn;

        bool portEditable = !connected && !sim;
        PortCombo.IsEnabled = portEditable;
        RefreshPortsButton.IsEnabled = portEditable;
        BaudCombo.IsEnabled = portEditable;
        DataBitsCombo.IsEnabled = portEditable;
        ParityCombo.IsEnabled = portEditable;
        StopBitsCombo.IsEnabled = portEditable;
        FlowCombo.IsEnabled = portEditable;

        ConnectButton.IsEnabled = !sim;
        SimulationToggle.IsEnabled = !connected;
        ConnectButton.Content = connected ? "Desconectar" : "Conectar";
    }

    // ---------------------------------------------------------------- frames

    private void OnFrameReceived(object? sender, FrameEventArgs e)
    {
        Dispatcher.UIThread.Post(() => AddFrame(e.Data, e.Direction));
    }

    private void AddFrame(byte[] data, string direction)
    {
        if (direction == "TX")
        {
            _bytesTx += data.Length;
        }
        else
        {
            _bytesRx += data.Length;
        }

        _frameCount++;
        var record = FrameRecord.Create((int)_frameCount, DateTime.Now, direction, data);
        _allFrames.Add(record);

        if (!_paused && MatchesFilter(record))
        {
            _visibleFrames.Add(record);
            RequestAutoScroll();
        }

        UpdateCounters();
    }

    private void RequestAutoScroll()
    {
        Dispatcher.UIThread.Post(() =>
        {
            if (_scrollViewer == null || !_autoScroll)
            {
                return;
            }

            // Keep following the tail unless the user has scrolled up manually.
            double bottomDistance = _scrollViewer.Extent.Height - _scrollViewer.Viewport.Height - _scrollViewer.Offset.Y;
            if (bottomDistance < 24)
            {
                _scrollViewer.ScrollToEnd();
            }
            else
            {
                _autoScroll = false;
            }
        }, DispatcherPriority.Background);
    }

    private bool MatchesFilter(FrameRecord record)
    {
        int dirIndex = DirectionFilterCombo.SelectedIndex; // 0 = Todo, 1 = TX, 2 = RX
        if (dirIndex == 1 && !record.IsTx)
        {
            return false;
        }

        if (dirIndex == 2 && record.IsTx)
        {
            return false;
        }

        string query = (SearchBox.Text ?? string.Empty).Trim();
        if (query.Length == 0)
        {
            return true;
        }

        return record.Hex.Contains(query, StringComparison.OrdinalIgnoreCase)
            || record.Ascii.Contains(query, StringComparison.OrdinalIgnoreCase);
    }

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
            _autoScroll = true;
            RequestAutoScroll();
        }
    }

    private void OnFilterChanged(object? sender, SelectionChangedEventArgs e)
    {
        if (_allFrames.Count == 0)
        {
            return;
        }

        RebuildVisible();
    }

    private void OnSearchChanged(object? sender, TextChangedEventArgs e)
    {
        RebuildVisible();
    }

    // ---------------------------------------------------------------- controls

    private void OnPauseClick(object? sender, RoutedEventArgs e)
    {
        _paused = !_paused;
        PauseButton.Content = _paused ? "Reanudar" : "Pausar";

        if (!_paused)
        {
            RebuildVisible();
        }
    }

    private void OnClearClick(object? sender, RoutedEventArgs e)
    {
        _allFrames.Clear();
        _visibleFrames.Clear();
        _bytesRx = 0;
        _bytesTx = 0;
        _frameCount = 0;
        _autoScroll = true;
        UpdateCounters();
    }

    private async void OnSaveClick(object? sender, RoutedEventArgs e)
    {
        var topLevel = TopLevel.GetTopLevel(this);
        if (topLevel == null)
        {
            return;
        }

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
            return;
        }

        try
        {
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

    private static string CsvLine(params object[] values)
    {
        return string.Join(";", values.Select(v => Quote(v?.ToString() ?? string.Empty)));
    }

    private static string Quote(string s)
    {
        return s.Contains(';') || s.Contains('"')
            ? "\"" + s.Replace("\"", "\"\"") + "\""
            : s;
    }

    private void OnSendClick(object? sender, RoutedEventArgs e)
    {
        byte[] data = ParseSendData(SendBox.Text ?? string.Empty);
        if (data.Length == 0)
        {
            return;
        }

        if (_simulationOn)
        {
            AddFrame(data, "TX");
        }
        else if (_serial.IsOpen)
        {
            _serial.Send(data);
        }
        else
        {
            SetTransientStatus("No hay conexión activa (use Simulación o Conectar)");
        }

        SendBox.Text = string.Empty;
    }

    private static byte[] ParseSendData(string text)
    {
        string trimmed = text.Trim();
        if (trimmed.Length == 0)
        {
            return Array.Empty<byte>();
        }

        var parts = trimmed.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var cleaned = parts.Select(p => p.StartsWith("0x", StringComparison.OrdinalIgnoreCase) ? p[2..] : p).ToArray();

        bool allPairHex = cleaned.All(p => p.Length == 2 && IsHexPair(p));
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
                bytes.Add(Convert.ToByte(s.Substring(i, 2), 16));
            }

            return bytes.ToArray();
        }

        return Encoding.ASCII.GetBytes(trimmed);
    }

    private static bool IsHexPair(string s) => s.Length == 2 && IsHexString(s);

    private static bool IsHexString(string s) => s.All(c => Uri.IsHexDigit(c));

    private static Parity ParseParity(string s) => s switch
    {
        "Par" => Parity.Even,
        "Impar" => Parity.Odd,
        _ => Parity.None,
    };

    private static StopBits ParseStopBits(string s) => s == "2" ? StopBits.Two : StopBits.One;

    private static Handshake ParseHandshake(string s) => s switch
    {
        "RTS-CTS" => Handshake.RequestToSend,
        "XON-XOFF" => Handshake.XOnXOff,
        _ => Handshake.None,
    };

    // ---------------------------------------------------------------- status

    private void UpdateCounters()
    {
        RxCounter.Text = $"RX: {_bytesRx} bytes";
        TxCounter.Text = $"TX: {_bytesTx} bytes";
        FrameCounter.Text = $"Tramas: {_frameCount}";
    }

    private void SetDisconnectedStatus()
    {
        StatusText.Text = "Desconectado";
        StatusText.Foreground = MutedText;
        StatusDot.Background = Gray;
    }

    private void SetSimulationStatus()
    {
        StatusText.Text = "Simulación activa";
        StatusText.Foreground = Amber;
        StatusDot.Background = Amber;
    }

    private void SetConnectedStatus(string port, int baud)
    {
        StatusText.Text = $"Conectado — {port} @ {baud}";
        StatusText.Foreground = Green;
        StatusDot.Background = Green;
    }

    private void SetTransientStatus(string message)
    {
        StatusText.Text = message;
        StatusText.Foreground = Amber;
        StatusDot.Background = Amber;
    }

    private void OnError(object? sender, Exception ex)
    {
        Dispatcher.UIThread.Post(() => SetTransientStatus("Error: " + ex.Message));
    }
}
