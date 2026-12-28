using System;

namespace SerialFrameSniffer.Services;

/// <summary>
/// Event payload for a captured or simulated frame.
/// </summary>
public sealed class FrameEventArgs : EventArgs
{
    public byte[] Data { get; }
    public DateTime Timestamp { get; }
    public string Direction { get; }

    public FrameEventArgs(byte[] data, DateTime timestamp, string direction)
    {
        Data = data;
        Timestamp = timestamp;
        Direction = direction;
    }
}
