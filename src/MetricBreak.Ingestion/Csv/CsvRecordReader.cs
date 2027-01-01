
using System.Text;

namespace MetricBreak.Ingestion.Csv;

internal static class CsvRecordReader
{
    public static List<string>? ReadRecord(TextReader reader, int recordNumber = 0) =>
        ReadRecord(reader, recordNumber, ',', false, out _);

    internal static List<string>? ReadRecord(
        TextReader reader, int recordNumber, char delimiter, bool allowLiteralQuotes,
        out int literalQuoteColumn)
    {
        literalQuoteColumn = 0;
        var fields = new List<string>();
        var field = new StringBuilder();

        var inQuotes = false;
        var quotedFieldClosed = false;
        var atFieldStart = true;
        var sawInput = false;

        while (true)
        {
            var next = reader.Read();

            if (next == -1)
            {
                if (inQuotes)
                    throw new FormatException(Locate(
                        "Unterminated quoted CSV field",
                        recordNumber,
                        fields.Count + 1));

                if (!sawInput)
                    return null;

                fields.Add(field.ToString());
                return fields;
            }

            sawInput = true;
            var c = (char)next;

            if (inQuotes)
            {
                if (c == '"')
                {
                    if (reader.Peek() == '"')
                    {
                        reader.Read();
                        field.Append('"');
                    }
                    else
                    {
                        inQuotes = false;
                        quotedFieldClosed = true;
                    }
                }
                else
                {
                    field.Append(c);
                }

                continue;
            }

            if (c == delimiter)
            {
                fields.Add(field.ToString());
                field.Clear();
                atFieldStart = true;
                quotedFieldClosed = false;
                continue;
            }

            if (c == '\r' || c == '\n')
            {
                if (c == '\r' && reader.Peek() == '\n')
                    reader.Read();

                fields.Add(field.ToString());
                return fields;
            }

            if (quotedFieldClosed)
            {
                throw new FormatException(Locate(
                    "Unexpected character after closing CSV quote",
                    recordNumber,
                    fields.Count + 1));
            }

            if (c == '"')
            {
                if (!atFieldStart)
                {
                    if (!allowLiteralQuotes)
                        throw new FormatException(Locate(
                            "Unexpected quote inside unquoted CSV field",
                            recordNumber,
                            fields.Count + 1));

                    if (literalQuoteColumn == 0) literalQuoteColumn = fields.Count + 1;
                    field.Append(c);
                    continue;
                }

                inQuotes = true;
                atFieldStart = false;
                continue;
            }

            field.Append(c);
            atFieldStart = false;
        }
    }

    private static string Locate(string message, int recordNumber, int column) =>
        recordNumber > 0
            ? $"{message} at record {recordNumber}, column {column}."
            : $"{message}.";
}
