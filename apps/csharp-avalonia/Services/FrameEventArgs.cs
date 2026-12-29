// Argumento de evento que transporta una trama: sus bytes, su hora y su dirección.

using System;

namespace SerialFrameSniffer.Services;

/// <summary>
/// Datos de evento para una trama capturada o simulada.
/// </summary>
public sealed class FrameEventArgs : EventArgs
{
    // Bytes que componen la trama.
    public byte[] Data { get; }

    // Instante en que se capturó o generó la trama.
    public DateTime Timestamp { get; }

    // Dirección de la trama: "TX" o "RX".
    public string Direction { get; }

    // Constructor que fija los tres datos de la trama.
    public FrameEventArgs(byte[] data, DateTime timestamp, string direction)
    {
        Data = data;
        Timestamp = timestamp;
        Direction = direction;
    }
}
