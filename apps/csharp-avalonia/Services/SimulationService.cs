using System;
using System.Text;
using System.Threading;

namespace SerialFrameSniffer.Services;

/// <summary>
/// Generates synthetic TX/RX frames (Modbus RTU and NMEA style) on a fixed interval,
/// so the UI can be exercised without real serial hardware.
/// </summary>
public sealed class SimulationService : IDisposable
{
    private readonly Random _rng = new();
    private Timer? _timer;
    private int _sequence;

    public event EventHandler<FrameEventArgs>? FrameReceived;

    public void Start()
    {
        if (_timer != null)
        {
            return;
        }

        _sequence = 0;
        // First frame shortly after start, then one frame every ~200 ms (5 frames/second).
        _timer = new Timer(OnTick, null, 150, 200);
    }

    public void Stop()
    {
        _timer?.Dispose();
        _timer = null;
    }

    private void OnTick(object? state)
    {
        bool isTx = _sequence % 2 == 0;
        byte[] data = isTx ? BuildModbusRequest(_sequence) : BuildRxFrame(_sequence);
        _sequence++;

        FrameReceived?.Invoke(this, new FrameEventArgs(data, DateTime.Now, isTx ? "TX" : "RX"));
    }

    private byte[] BuildModbusRequest(int seq)
    {
        // Modbus RTU: read holding registers (function 0x03).
        ushort startAddress = (ushort)((seq * 2) % 0x100);
        var body = new byte[]
        {
            0x01, 0x03,
            (byte)(startAddress >> 8), (byte)(startAddress & 0xFF),
            0x00, 0x0A,
        };

        return AppendCrc(body);
    }

    private byte[] BuildRxFrame(int seq)
    {
        int variant = (seq - 1) / 2 % 3;
        return variant switch
        {
            0 => BuildModbusResponse(),
            1 => BuildNmeaSentence("GPGGA", BuildGgaBody()),
            _ => BuildNmeaSentence("GNRMC", BuildRmcBody()),
        };
    }

    private byte[] BuildModbusResponse()
    {
        // Modbus RTU: response with 2 bytes of register data.
        var body = new byte[]
        {
            0x01, 0x03, 0x02,
            (byte)_rng.Next(0, 256),
            (byte)_rng.Next(0, 256),
        };

        return AppendCrc(body);
    }

    private string BuildGgaBody()
    {
        return $"{DateTime.UtcNow:HHmmss}.00,4042.{_rng.Next(0, 10000):D4},N,07400.{_rng.Next(0, 10000):D4},W,1,08,0.9,{_rng.Next(40, 60)}.0,M,46.9,M,,";
    }

    private string BuildRmcBody()
    {
        return $"{DateTime.UtcNow:HHmmss}.00,A,4042.{_rng.Next(0, 10000):D4},N,07400.{_rng.Next(0, 10000):D4},W,0.0,0.0,{DateTime.UtcNow:ddMMyy},,,A";
    }

    private static byte[] BuildNmeaSentence(string talker, string body)
    {
        string payload = talker + "," + body;

        int checksum = 0;
        foreach (char c in payload)
        {
            checksum ^= (byte)c;
        }

        string sentence = "$" + payload + "*" + checksum.ToString("X2") + "\r\n";
        return Encoding.ASCII.GetBytes(sentence);
    }

    private static byte[] AppendCrc(byte[] body)
    {
        ushort crc = ModbusCrc16(body);
        var result = new byte[body.Length + 2];
        Array.Copy(body, result, body.Length);
        result[body.Length] = (byte)(crc & 0xFF);
        result[body.Length + 1] = (byte)(crc >> 8);
        return result;
    }

    private static ushort ModbusCrc16(byte[] data)
    {
        ushort crc = 0xFFFF;
        foreach (byte b in data)
        {
            crc ^= b;
            for (int i = 0; i < 8; i++)
            {
                if ((crc & 1) != 0)
                {
                    crc = (ushort)((crc >> 1) ^ 0xA001);
                }
                else
                {
                    crc >>= 1;
                }
            }
        }

        return crc;
    }

    public void Dispose() => Stop();
}
