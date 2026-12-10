param(
    [Parameter(Mandatory)]
    [ValidateRange(1, 60)]
    [int] $Minutes
)

$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

public static class LyssnaTimingLoopback {
    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface DeviceEnumerator {
        void EnumAudioEndpoints(int flow, int mask, out IntPtr devices);
        void GetDefaultAudioEndpoint(int flow, int role, out Device device);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface Device {
        void Activate(ref Guid iid, uint context, IntPtr activation, [MarshalAs(UnmanagedType.IUnknown)] out object client);
    }

    [ComImport, Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface AudioClient {
        void Initialize(int mode, uint flags, long duration, long period, IntPtr format, IntPtr session);
        void GetBufferSize(out uint frames);
        void GetStreamLatency(out long latency);
        void GetCurrentPadding(out uint frames);
        void IsFormatSupported(int mode, IntPtr format, out IntPtr closest);
        void GetMixFormat(out IntPtr format);
        void GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
        void Start();
        void Stop();
        void Reset();
        void SetEventHandle(IntPtr handle);
        void GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    [ComImport, Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface CaptureClient {
        void GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong devicePosition, out ulong qpcPosition);
        void ReleaseBuffer(uint frames);
        void GetNextPacketSize(out uint frames);
    }

    static void Release(object value) {
        if (value != null) Marshal.ReleaseComObject(value);
    }

    static double Sample(byte[] bytes, int at, int bits, bool floating) {
        if (floating) return BitConverter.ToSingle(bytes, at);
        if (bits == 16) return BitConverter.ToInt16(bytes, at) / 32768.0;
        if (bits == 24) return ((bytes[at] << 8 | bytes[at + 1] << 16 | bytes[at + 2] << 24) >> 8) / 8388608.0;
        return BitConverter.ToInt32(bytes, at) / 2147483648.0;
    }

    public static void Run(int minutes) {
        var enumeratorClass = new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E");
        var enumerator = (DeviceEnumerator)Activator.CreateInstance(Type.GetTypeFromCLSID(enumeratorClass));
        Device device = null;
        AudioClient audio = null;
        CaptureClient capture = null;
        bool started = false;
        try {
            // Default render endpoint for multimedia. Capture stays inside Windows loopback.
            enumerator.GetDefaultAudioEndpoint(0, 1, out device);
            var clientId = typeof(AudioClient).GUID;
            device.Activate(ref clientId, 23, IntPtr.Zero, out object client);
            audio = (AudioClient)client;
            audio.GetMixFormat(out IntPtr format);
            int channels, sampleRate, blockAlign, bits;
            bool floating;
            try {
                int tag = (ushort)Marshal.ReadInt16(format);
                channels = (ushort)Marshal.ReadInt16(format, 2);
                sampleRate = Marshal.ReadInt32(format, 4);
                blockAlign = (ushort)Marshal.ReadInt16(format, 12);
                bits = (ushort)Marshal.ReadInt16(format, 14);
                if (tag == 0xfffe) tag = Marshal.ReadInt32(format, 24);
                floating = tag == 3 && bits == 32;
                if (!floating && !(tag == 1 && (bits == 16 || bits == 24 || bits == 32))) {
                    throw new NotSupportedException("The Windows endpoint has an unsupported loopback sample format.");
                }
                audio.Initialize(0, 0x00020000, 1000000, 0, format, IntPtr.Zero);
            } finally {
                Marshal.FreeCoTaskMem(format);
            }
            var captureId = typeof(CaptureClient).GUID;
            audio.GetService(ref captureId, out object captureObject);
            capture = (CaptureClient)captureObject;
            audio.GetDevicePeriod(out long period, out _);
            audio.Start();
            started = true;

            double qpcToUnixMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
                - Stopwatch.GetTimestamp() * (1000.0 / Stopwatch.Frequency);
            Console.WriteLine(FormattableString.Invariant(
                $"{{\"event\":\"windows-audio-ready\",\"sampleRate\":{sampleRate},\"channels\":{channels},\"periodMs\":{period / 10000.0:F3},\"qpcToUnixMs\":{qpcToUnixMs:F3}}}"));
            var running = Stopwatch.StartNew();
            byte[] buffer = Array.Empty<byte>();
            while (running.Elapsed.TotalMinutes < minutes) {
                capture.GetNextPacketSize(out uint pending);
                while (pending > 0) {
                    capture.GetBuffer(out IntPtr data, out uint frames, out uint flags, out _, out ulong qpc);
                    if (frames == 0) break;
                    double peak = 0;
                    int firstSignal = -1;
                    try {
                        if ((flags & 2) == 0) {
                            int size = checked((int)frames * blockAlign);
                            if (buffer.Length < size) buffer = new byte[size];
                            Marshal.Copy(data, buffer, 0, size);
                            for (int frame = 0; frame < frames; frame++) {
                                for (int channel = 0; channel < channels; channel++) {
                                    double value = Math.Abs(Sample(buffer, frame * blockAlign + channel * (bits / 8), bits, floating));
                                    if (!double.IsFinite(value)) continue;
                                    peak = Math.Max(peak, value);
                                    if (firstSignal < 0 && value >= 0.003) firstSignal = frame;
                                }
                            }
                        }
                    } finally {
                        capture.ReleaseBuffer(frames);
                    }
                    double packetAtMs = qpcToUnixMs + qpc / 10000.0;
                    Console.WriteLine(FormattableString.Invariant(
                        $"{{\"event\":\"windows-audio-packet\",\"packetAtMs\":{packetAtMs:F3},\"frames\":{frames},\"flags\":{flags},\"peak\":{peak:F6},\"firstSignalFrame\":{firstSignal}}}"));
                    capture.GetNextPacketSize(out pending);
                }
                Thread.Sleep(5);
            }
        } finally {
            try { if (started) audio.Stop(); }
            finally {
                Release(capture);
                Release(audio);
                Release(device);
                Release(enumerator);
            }
        }
    }
}
'@

[LyssnaTimingLoopback]::Run($Minutes)
