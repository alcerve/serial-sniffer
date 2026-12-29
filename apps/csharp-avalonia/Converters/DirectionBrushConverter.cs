// Convertidor que asigna a cada dirección (TX/RX) un color de acento para la vista.

using System;
using System.Globalization;
using Avalonia.Data.Converters;
using Avalonia.Media;

namespace SerialFrameSniffer.Converters;

/// <summary>
/// Convierte un valor booleano "es TX" en el pincel de color de la dirección
/// (verde para TX, azul para RX).
/// </summary>
public sealed class DirectionBrushConverter : IValueConverter
{
    // Colores de acento: verde para TX y azul para RX.
    private static readonly IBrush TxBrush = new SolidColorBrush(Color.Parse("#6EE7B7"));
    private static readonly IBrush RxBrush = new SolidColorBrush(Color.Parse("#7DD3FC"));

    // Convierte el booleano (true = TX) en el pincel correspondiente.
    public object? Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
        => value is true ? TxBrush : RxBrush;

    // La conversión inversa no se utiliza en esta aplicación.
    public object? ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture)
        => throw new NotSupportedException();
}
