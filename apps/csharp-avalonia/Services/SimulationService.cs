// Servicio que genera tramas sintéticas TX/RX (estilo Modbus RTU y NMEA) a intervalos
// fijos, para poder ejercitar la interfaz sin hardware serie real.

using System;
using System.Text;
using System.Threading;

namespace SerialFrameSniffer.Services;

/// <summary>
/// Genera tramas TX/RX sintéticas (estilo Modbus RTU y NMEA) a intervalos fijos,
/// de modo que la interfaz pueda ejercitarse sin hardware serie real.
/// </summary>
public sealed class SimulationService : IDisposable
{
    // Generador de números aleatorios para variar los datos de las tramas.
    private readonly Random _rng = new();

    // Temporizador que produce una trama cada cierto tiempo.
    private Timer? _timer;

    // Contador de tramas generadas (determina la alternancia TX/RX y los datos).
    private int _sequence;

    // Evento lanzado con cada trama generada.
    public event EventHandler<FrameEventArgs>? FrameReceived;

    // Arranca la simulación (no hace nada si ya está en marcha).
    public void Start()
    {
        if (_timer != null)
        {
            return;                     // Ya está en marcha.
        }

        _sequence = 0;                  // Reinicia el contador.
        // Primera trama poco después de arrancar y luego una cada ~200 ms (5 tramas/segundo).
        _timer = new Timer(OnTick, null, 150, 200);
    }

    // Detiene la simulación y libera el temporizador.
    public void Stop()
    {
        _timer?.Dispose();
        _timer = null;
    }

    // Se ejecuta en cada "tick": genera una trama TX o RX alternando.
    private void OnTick(object? state)
    {
        bool isTx = _sequence % 2 == 0;   // Las tramas pares son TX; las impares, RX.
        byte[] data = isTx ? BuildModbusRequest(_sequence) : BuildRxFrame(_sequence);
        _sequence++;                      // Avanza el contador.

        FrameReceived?.Invoke(this, new FrameEventArgs(data, DateTime.Now, isTx ? "TX" : "RX"));
    }

    // Construye una petición Modbus RTU de lectura de registros (función 0x03).
    private byte[] BuildModbusRequest(int seq)
    {
        // Dirección inicial del registro, que varía con el contador de secuencia.
        ushort startAddress = (ushort)((seq * 2) % 0x100);

        // Cuerpo de la petición: esclavo 0x01, función 0x03, dirección y cantidad 0x000A.
        var body = new byte[]
        {
            0x01, 0x03,
            (byte)(startAddress >> 8), (byte)(startAddress & 0xFF),
            0x00, 0x0A,
        };

        // Añade el CRC16 de Modbus al final.
        return AppendCrc(body);
    }

    // Construye una trama de respuesta RX, alternando entre Modbus y NMEA.
    private byte[] BuildRxFrame(int seq)
    {
        int variant = (seq - 1) / 2 % 3;   // Rota entre 0, 1 y 2.
        return variant switch
        {
            0 => BuildModbusResponse(),                              // Respuesta Modbus.
            1 => BuildNmeaSentence("GPGGA", BuildGgaBody()),          // Sentencia NMEA GGA.
            _ => BuildNmeaSentence("GNRMC", BuildRmcBody()),          // Sentencia NMEA RMC.
        };
    }

    // Construye una respuesta Modbus RTU con 2 bytes de datos de registro.
    private byte[] BuildModbusResponse()
    {
        // Cuerpo de la respuesta: esclavo 0x01, función 0x03, 2 bytes de datos aleatorios.
        var body = new byte[]
        {
            0x01, 0x03, 0x02,
            (byte)_rng.Next(0, 256),
            (byte)_rng.Next(0, 256),
        };

        return AppendCrc(body);
    }

    // Construye el cuerpo (sin checksum) de una sentencia NMEA $GPGGA.
    private string BuildGgaBody()
    {
        return $"{DateTime.UtcNow:HHmmss}.00,4042.{_rng.Next(0, 10000):D4},N,07400.{_rng.Next(0, 10000):D4},W,1,08,0.9,{_rng.Next(40, 60)}.0,M,46.9,M,,";
    }

    // Construye el cuerpo (sin checksum) de una sentencia NMEA $GNRMC.
    private string BuildRmcBody()
    {
        return $"{DateTime.UtcNow:HHmmss}.00,A,4042.{_rng.Next(0, 10000):D4},N,07400.{_rng.Next(0, 10000):D4},W,0.0,0.0,{DateTime.UtcNow:ddMMyy},,,A";
    }

    // Monta una sentencia NMEA completa "$<talker>,<body>*<checksum>\r\n" con su checksum XOR.
    private static byte[] BuildNmeaSentence(string talker, string body)
    {
        // La parte sobre la que se calcula el checksum es "talker,body" (sin '$' ni '*').
        string payload = talker + "," + body;

        // Calcula el checksum NMEA como XOR de todos los caracteres del payload.
        int checksum = 0;
        foreach (char c in payload)
        {
            checksum ^= (byte)c;
        }

        // Construye la sentencia completa y la codifica a ASCII.
        string sentence = "$" + payload + "*" + checksum.ToString("X2") + "\r\n";
        return Encoding.ASCII.GetBytes(sentence);
    }

    // Añade el CRC16 de Modbus (byte bajo primero) al final de un cuerpo de trama.
    private static byte[] AppendCrc(byte[] body)
    {
        ushort crc = ModbusCrc16(body);                    // Calcula el CRC del cuerpo.
        var result = new byte[body.Length + 2];            // Reserva cuerpo + 2 bytes de CRC.
        Array.Copy(body, result, body.Length);             // Copia el cuerpo.
        result[body.Length] = (byte)(crc & 0xFF);          // Byte bajo del CRC.
        result[body.Length + 1] = (byte)(crc >> 8);        // Byte alto del CRC.
        return result;
    }

    // Calcula el CRC16 de Modbus (polinomio 0xA001, valor inicial 0xFFFF).
    private static ushort ModbusCrc16(byte[] data)
    {
        ushort crc = 0xFFFF;                        // Valor inicial del CRC.
        foreach (byte b in data)
        {
            crc ^= b;                               // Mezcla el byte en el CRC.
            for (int i = 0; i < 8; i++)
            {
                if ((crc & 1) != 0)
                {
                    crc = (ushort)((crc >> 1) ^ 0xA001);   // Bit a 1: desplaza y aplica el polinomio.
                }
                else
                {
                    crc >>= 1;                              // Bit a 0: solo desplaza.
                }
            }
        }

        return crc;
    }

    public void Dispose() => Stop();
}
