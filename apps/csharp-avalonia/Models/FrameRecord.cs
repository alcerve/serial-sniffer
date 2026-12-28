using System;
using System.Text;

namespace SerialFrameSniffer.Models;

/// <summary>
/// A single captured frame, ready to be displayed in the frame list.
/// </summary>
public sealed class FrameRecord
{
    public int Index { get; }
    public DateTime Timestamp { get; }
    public string TimeText => Timestamp.ToString("HH:mm:ss.fff");
    public string Direction { get; }
    public int Length { get; }
    public string Hex { get; }
    public string Ascii { get; }
    public bool IsTx => Direction == "TX";

    private FrameRecord(int index, DateTime timestamp, string direction, int length, string hex, string ascii)
    {
        Index = index;
        Timestamp = timestamp;
        Direction = direction;
        Length = length;
        Hex = hex;
        Ascii = ascii;
    }

    public static FrameRecord Create(int index, DateTime timestamp, string direction, byte[] payload)
    {
        var hex = new StringBuilder(payload.Length * 3);
        var ascii = new StringBuilder(payload.Length);

        foreach (byte b in payload)
        {
            if (hex.Length > 0)
            {
                hex.Append(' ');
            }

            hex.Append(b.ToString("X2"));

            // Printable ASCII range; everything else is shown as a dot.
            ascii.Append(b >= 32 && b < 127 ? (char)b : '.');
        }

        return new FrameRecord(index, timestamp, direction, payload.Length, hex.ToString(), ascii.ToString());
    }
}
