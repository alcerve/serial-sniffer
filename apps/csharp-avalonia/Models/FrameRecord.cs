// Modelo de datos de una trama capturada: guarda los bytes ya formateados en
// hexadecimal y ASCII, junto con sus metadatos (#, hora, dirección y longitud).

using System;
using System.Text;

namespace SerialFrameSniffer.Models;

/// <summary>
/// Una única trama capturada, lista para mostrarse en la lista de tramas.
/// </summary>
public sealed class FrameRecord
{
    // Índice consecutivo de la trama dentro de la captura.
    public int Index { get; }

    // Instante exacto en que se capturó la trama.
    public DateTime Timestamp { get; }

    // Hora formateada como HH:MM:SS.mmm, calculada a partir de Timestamp.
    public string TimeText => Timestamp.ToString("HH:mm:ss.fff");

    // Dirección de la trama: "TX" o "RX".
    public string Direction { get; }

    // Número de bytes que contiene la trama.
    public int Length { get; }

    // Representación hexadecimal de los bytes, separados por espacios.
    public string Hex { get; }

    // Representación ASCII de los bytes (los no imprimibles se muestran como '.').
    public string Ascii { get; }

    // true si la trama es de envío (TX).
    public bool IsTx => Direction == "TX";

    // Constructor privado: las tramas solo se crean a través del método factoría Create.
    private FrameRecord(int index, DateTime timestamp, string direction, int length, string hex, string ascii)
    {
        Index = index;
        Timestamp = timestamp;
        Direction = direction;
        Length = length;
        Hex = hex;
        Ascii = ascii;
    }

    // Factoría que construye una FrameRecord a partir de los bytes de una trama,
    // generando automáticamente las representaciones hexadecimal y ASCII.
    public static FrameRecord Create(int index, DateTime timestamp, string direction, byte[] payload)
    {
        // Reserva espacio: cada byte ocupa 2 dígitos hex + 1 espacio de separación.
        var hex = new StringBuilder(payload.Length * 3);
        var ascii = new StringBuilder(payload.Length);

        foreach (byte b in payload)
        {
            // Añade un espacio de separación entre bytes (excepto antes del primero).
            if (hex.Length > 0)
            {
                hex.Append(' ');
            }

            // Convierte el byte a hexadecimal de 2 dígitos en mayúsculas.
            hex.Append(b.ToString("X2"));

            // Rango ASCII imprimible (32-126); el resto se muestra como un punto.
            ascii.Append(b >= 32 && b < 127 ? (char)b : '.');
        }

        return new FrameRecord(index, timestamp, direction, payload.Length, hex.ToString(), ascii.ToString());
    }
}
