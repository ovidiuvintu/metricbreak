using System.Text;

namespace MetricBreak.Ingestion.Csv;

public static class CsvText
{
    public const string UnsupportedEncodingMessage =
        "CSV encoding is not supported. Save the file as UTF-8 and import it again.";

    public static StreamReader Open(Stream stream, bool leaveOpen = false)
    {
        ArgumentNullException.ThrowIfNull(stream);

        return new StreamReader(
            stream,
            DetectEncoding(stream),
            detectEncodingFromByteOrderMarks: false,
            leaveOpen: leaveOpen);
    }

    private static Encoding DetectEncoding(Stream stream)
    {
        if (!stream.CanSeek)
        {
            return new UTF8Encoding(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);
        }

        var start = stream.Position;
        Span<byte> bom = stackalloc byte[3];
        var read = stream.Read(bom);
        stream.Position = start;

        if (read >= 3 && bom[0] == 0xEF && bom[1] == 0xBB && bom[2] == 0xBF)
        {
            return new UTF8Encoding(encoderShouldEmitUTF8Identifier: true, throwOnInvalidBytes: true);
        }

        if (read >= 2 && bom[0] == 0xFF && bom[1] == 0xFE)
        {
            return new UnicodeEncoding(bigEndian: false, byteOrderMark: true, throwOnInvalidBytes: true);
        }

        if (read >= 2 && bom[0] == 0xFE && bom[1] == 0xFF)
        {
            return new UnicodeEncoding(bigEndian: true, byteOrderMark: true, throwOnInvalidBytes: true);
        }

        return new UTF8Encoding(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);
    }

    public static void ThrowIfUnsupportedEncoding(Exception exception)
    {
        ArgumentNullException.ThrowIfNull(exception);

        if (exception is DecoderFallbackException)
        {
            throw new FormatException(UnsupportedEncodingMessage);
        }
    }
}
