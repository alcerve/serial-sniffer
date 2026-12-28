using System;
using System.Globalization;
using Avalonia.Data.Converters;
using Avalonia.Media;

namespace SerialFrameSniffer.Converters;

/// <summary>
/// Maps a boolean "is TX" value to the direction accent brush (green for TX, blue for RX).
/// </summary>
public sealed class DirectionBrushConverter : IValueConverter
{
    private static readonly IBrush TxBrush = new SolidColorBrush(Color.Parse("#6EE7B7"));
    private static readonly IBrush RxBrush = new SolidColorBrush(Color.Parse("#7DD3FC"));

    public object? Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
        => value is true ? TxBrush : RxBrush;

    public object? ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture)
        => throw new NotSupportedException();
}
