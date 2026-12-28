using System;
using System.Collections.Generic;
using System.IO.Ports;
using System.Threading;

namespace SerialFrameSniffer.Services;

/// <summary>
/// Wraps <see cref="SerialPort"/> and assembles raw bytes into frames using a
/// configurable delimiter and/or a silence timeout.
/// </summary>
public sealed class SerialPortService : IDisposable
{
    private readonly List<byte> _buffer = new();
    private readonly byte[] _delimiter;
    private readonly int _silenceMs;

    private SerialPort? _port;
    private Timer? _silenceTimer;

    public event EventHandler<FrameEventArgs>? FrameReceived;
    public event EventHandler<Exception>? ErrorOccurred;

    public SerialPortService(byte[] delimiter, int silenceMs)
    {
        _delimiter = delimiter;
        _silenceMs = silenceMs;
    }

    public bool IsOpen => _port is { IsOpen: true };

    public void Open(string portName, int baudRate, int dataBits, Parity parity, StopBits stopBits, Handshake handshake)
    {
        Close();

        _port = new SerialPort(portName, baudRate, parity, dataBits, stopBits)
        {
            Handshake = handshake,
            ReadTimeout = 500,
            WriteTimeout = 500,
        };

        _port.DataReceived += OnDataReceived;
        _port.ErrorReceived += OnErrorReceived;
        _port.Open();

        _silenceTimer = new Timer(OnSilenceElapsed, null, Timeout.Infinite, Timeout.Infinite);
    }

    public void Close()
    {
        _silenceTimer?.Dispose();
        _silenceTimer = null;

        if (_port != null)
        {
            _port.DataReceived -= OnDataReceived;
            _port.ErrorReceived -= OnErrorReceived;
            try { _port.Close(); } catch { /* ignore */ }
            _port.Dispose();
            _port = null;
        }

        lock (_buffer)
        {
            _buffer.Clear();
        }
    }

    /// <summary>
    /// Writes bytes to the open port and raises a TX frame.
    /// </summary>
    public void Send(byte[] data)
    {
        if (_port is not { IsOpen: true })
        {
            ErrorOccurred?.Invoke(this, new InvalidOperationException("El puerto no está abierto."));
            return;
        }

        try
        {
            _port.Write(data, 0, data.Length);
            FrameReceived?.Invoke(this, new FrameEventArgs(data, DateTime.Now, "TX"));
        }
        catch (Exception ex)
        {
            ErrorOccurred?.Invoke(this, ex);
        }
    }

    private void OnDataReceived(object sender, SerialDataReceivedEventArgs e)
    {
        if (_port is not { IsOpen: true })
        {
            return;
        }

        int available = _port.BytesToRead;
        if (available <= 0)
        {
            return;
        }

        var chunk = new byte[available];
        int read = _port.Read(chunk, 0, available);
        if (read <= 0)
        {
            return;
        }

        lock (_buffer)
        {
            for (int i = 0; i < read; i++)
            {
                _buffer.Add(chunk[i]);
            }

            DrainDelimitedFrames();
        }

        RestartSilenceTimer();
    }

    private void OnSilenceElapsed(object? state)
    {
        lock (_buffer)
        {
            DrainDelimitedFrames();
            if (_buffer.Count > 0)
            {
                var frame = _buffer.ToArray();
                _buffer.Clear();
                FrameReceived?.Invoke(this, new FrameEventArgs(frame, DateTime.Now, "RX"));
            }
        }
    }

    private void DrainDelimitedFrames()
    {
        while (true)
        {
            int idx = IndexOf(_buffer, _delimiter);
            if (idx < 0)
            {
                break;
            }

            var frame = _buffer.GetRange(0, idx).ToArray();
            _buffer.RemoveRange(0, idx + _delimiter.Length);

            if (frame.Length > 0)
            {
                FrameReceived?.Invoke(this, new FrameEventArgs(frame, DateTime.Now, "RX"));
            }
        }
    }

    private void RestartSilenceTimer()
    {
        _silenceTimer?.Change(_silenceMs, Timeout.Infinite);
    }

    private void OnErrorReceived(object sender, SerialErrorReceivedEventArgs e)
    {
        ErrorOccurred?.Invoke(this, new InvalidOperationException($"Error de puerto serie: {e.EventType}"));
    }

    private static int IndexOf(List<byte> list, byte[] pattern)
    {
        for (int i = 0; i <= list.Count - pattern.Length; i++)
        {
            bool match = true;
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
                return i;
            }
        }

        return -1;
    }

    public void Dispose() => Close();
}
