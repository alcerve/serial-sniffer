// Clase Application de Avalonia: inicializa los recursos XAML globales (App.axaml)
// y crea la ventana principal cuando el framework termina de inicializarse.

using Avalonia;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Markup.Xaml;

namespace SerialFrameSniffer;

public partial class App : Application
{
    // Se ejecuta al arrancar: carga los recursos y estilos declarados en App.axaml
    // (en este caso, el tema Fluent oscuro).
    public override void Initialize()
    {
        AvaloniaXamlLoader.Load(this);
    }

    // Se ejecuta cuando el framework ya está listo: aquí se asigna la ventana principal
    // al ciclo de vida de escritorio clásico.
    public override void OnFrameworkInitializationCompleted()
    {
        if (ApplicationLifetime is IClassicDesktopStyleApplicationLifetime desktop)
        {
            desktop.MainWindow = new MainWindow();
        }

        base.OnFrameworkInitializationCompleted();
    }
}
