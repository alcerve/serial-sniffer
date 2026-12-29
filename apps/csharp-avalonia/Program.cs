// Punto de entrada de la aplicación de escritorio: aquí se configura Avalonia
// y se arranca el ciclo de vida clásico de ventana.

using System;
using Avalonia;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Fonts.Inter;

namespace SerialFrameSniffer;

internal static class Program
{
    // Atributo obligatorio para la interfaz de escritorio: garantiza que el hilo
    // principal use el modelo de subprocesos de un solo hilo (STA) que requiere WinUI.
    [STAThread]
    public static void Main(string[] args) =>
        // Construye y arranca la aplicación de escritorio con los argumentos recibidos.
        BuildAvaloniaApp().StartWithClassicDesktopLifetime(args);

    // Configuración de Avalonia (no eliminar): registra la clase App, detecta la
    // plataforma, activa la fuente Inter y el registro de trazas. También la usa
    // el diseñador visual.
    public static AppBuilder BuildAvaloniaApp() =>
        AppBuilder.Configure<App>()          // Configura la Application (App).
            .UsePlatformDetect()             // Detecta automáticamente la plataforma (Windows/Linux/macOS).
            .WithInterFont()                 // Registra la fuente Inter.
            .LogToTrace();                   // Envía los logs a los trazadores del sistema.
}
