// Servicio que envuelve System.IO.Ports.SerialPort y convierte los bytes crudos
// en tramas delimitadas por un separador y/o por un tiempo de silencio.

using System;
using System.Collections.Generic;
using System.IO.Ports;
using System.Threading;

namespace SerialFrameSniffer.Services;

/// <summary>
/// Envuelve <see cref="SerialPort"/> y ensambla los bytes crudos en tramas usando
/// un delimitador configurable y/o un tiempo de silencio.
/// </summary>
public sealed class SerialPortService : IDisposable
{
    // Búfer temporal donde se acumulan los bytes recibidos hasta completar una trama.
    private readonly List<byte> _buffer = new();

    // Secuencia de bytes que delimita una trama (por defecto '\n').
    private readonly byte[] _delimiter;

    // Milisegundos de silencio tras los cuales se cierra la trama actual.
    private readonly int _silenceMs;

    // Objeto SerialPort subyacente (null si no está abierto).
    private SerialPort? _port;

    // Temporizador que detecta el silencio y fuerza el cierre de la trama pendiente.
    private Timer? _silenceTimer;

    // Evento lanzado cuando se completa una trama (RX o TX).
    public event EventHandler<FrameEventArgs>? FrameReceived;

    // Evento lanzado cuando se produce un error.
    public event EventHandler<Exception>? ErrorOccurred;

    // Constructor: guarda el delimitador y el tiempo de silencio configurados.
    public SerialPortService(byte[] delimiter, int silenceMs)
    {
        _delimiter = delimiter;
        _silenceMs = silenceMs;
    }

    // true si el puerto subyacente está abierto.
    public bool IsOpen => _port is { IsOpen: true };

    // Abre el puerto con los parámetros dados y arranca el temporizador de silencio.
    public void Open(string portName, int baudRate, int dataBits, Parity parity, StopBits stopBits, Handshake handshake)
    {
        // Cierra cualquier puerto previo antes de abrir uno nuevo.
        Close();

        // Crea y configura el SerialPort con los parámetros recibidos.
        _port = new SerialPort(portName, baudRate, parity, dataBits, stopBits)
        {
            Handshake = handshake,     // Control de flujo.
            ReadTimeout = 500,         // Timeout de lectura en milisegundos.
            WriteTimeout = 500,        // Timeout de escritura en milisegundos.
        };

        // Suscribe los eventos de recepción de datos y de error.
        _port.DataReceived += OnDataReceived;
        _port.ErrorReceived += OnErrorReceived;

        // Abre el puerto.
        _port.Open();

        // Crea el temporizador de silencio, inicialmente desactivado.
        _silenceTimer = new Timer(OnSilenceElapsed, null, Timeout.Infinite, Timeout.Infinite);
    }

    // Cierra y libera el puerto y el temporizador, y limpia el búfer.
    public void Close()
    {
        _silenceTimer?.Dispose();   // Detiene y libera el temporizador.
        _silenceTimer = null;

        if (_port != null)
        {
            _port.DataReceived -= OnDataReceived;   // Desuscribe los eventos del puerto.
            _port.ErrorReceived -= OnErrorReceived;
            try { _port.Close(); } catch { /* ignorar */ }  // Cierra el puerto.
            _port.Dispose();                          // Libera el objeto SerialPort.
            _port = null;
        }

        lock (_buffer)
        {
            _buffer.Clear();        // Limpia los bytes pendientes.
        }
    }

    /// <summary>
    /// Escribe bytes en el puerto abierto y lanza una trama TX.
    /// </summary>
    public void Send(byte[] data)
    {
        // Si el puerto no está abierto, avisa y no hace nada.
        if (_port is not { IsOpen: true })
        {
            ErrorOccurred?.Invoke(this, new InvalidOperationException("El puerto no está abierto."));
            return;
        }

        try
        {
            _port.Write(data, 0, data.Length);                                        // Escribe los bytes por el puerto.
            FrameReceived?.Invoke(this, new FrameEventArgs(data, DateTime.Now, "TX")); // Registra la trama TX.
        }
        catch (Exception ex)
        {
            ErrorOccurred?.Invoke(this, ex);                                          // Propaga el error.
        }
    }

    // Se ejecuta (en un hilo del pool) cuando llegan datos al puerto.
    private void OnDataReceived(object sender, SerialDataReceivedEventArgs e)
    {
        if (_port is not { IsOpen: true })
        {
            return;                 // Puerto cerrado: no se procesa.
        }

        int available = _port.BytesToRead;   // Bytes pendientes de leer.
        if (available <= 0)
        {
            return;                 // No hay nada que leer.
        }

        var chunk = new byte[available];                    // Reserva espacio para los bytes.
        int read = _port.Read(chunk, 0, available);         // Lee los bytes disponibles.
        if (read <= 0)
        {
            return;                 // Lectura vacía.
        }

        lock (_buffer)
        {
            // Añade los bytes leídos al búfer.
            for (int i = 0; i < read; i++)
            {
                _buffer.Add(chunk[i]);
            }

            // Extrae las tramas completas delimitadas por el separador.
            DrainDelimitedFrames();
        }

        // Reinicia el temporizador de silencio: la llegada de datos indica actividad.
        RestartSilenceTimer();
    }

    // Se ejecuta cuando expira el tiempo de silencio: cierra la trama pendiente.
    private void OnSilenceElapsed(object? state)
    {
        lock (_buffer)
        {
            DrainDelimitedFrames();          // Primero extrae tramas delimitadas, si las hay.
            if (_buffer.Count > 0)
            {
                // Lo que quede en el búfer se considera una trama completa (fin por silencio).
                var frame = _buffer.ToArray();
                _buffer.Clear();
                FrameReceived?.Invoke(this, new FrameEventArgs(frame, DateTime.Now, "RX"));
            }
        }
    }

    // Extrae del búfer todas las tramas completas separadas por el delimitador.
    private void DrainDelimitedFrames()
    {
        while (true)
        {
            int idx = IndexOf(_buffer, _delimiter);  // Busca la siguiente aparición del delimitador.
            if (idx < 0)
            {
                break;                              // No hay más delimitadores.
            }

            var frame = _buffer.GetRange(0, idx).ToArray();         // Bytes hasta el delimitador.
            _buffer.RemoveRange(0, idx + _delimiter.Length);         // Descarta trama + delimitador.

            if (frame.Length > 0)
            {
                // Emite la trama solo si no está vacía.
                FrameReceived?.Invoke(this, new FrameEventArgs(frame, DateTime.Now, "RX"));
            }
        }
    }

    // Reinicia el temporizador de silencio para que cuente desde ahora.
    private void RestartSilenceTimer()
    {
        _silenceTimer?.Change(_silenceMs, Timeout.Infinite);
    }

    // Se ejecuta cuando el puerto notifica un error de hardware.
    private void OnErrorReceived(object sender, SerialErrorReceivedEventArgs e)
    {
        ErrorOccurred?.Invoke(this, new InvalidOperationException($"Error de puerto serie: {e.EventType}"));
    }

    // Busca la primera aparición de "pattern" dentro de "list" y devuelve su índice (-1 si no está).
    private static int IndexOf(List<byte> list, byte[] pattern)
    {
        // Recorre todas las posiciones donde el patrón puede encajar.
        for (int i = 0; i <= list.Count - pattern.Length; i++)
        {
            bool match = true;
            // Compara byte a byte el patrón contra la lista.
            for (int j = 0; j < pattern.Length; j++)
            {
                if (list[i + j] != pattern[j])
                {
                    match = false;
                    break;
                }
            }

            if (match)
            {
                return i;       // Encontrado en la posición i.
            }
        }

        return -1;              // No encontrado.
    }

    public void Dispose() => Close();
}
