using System.Text;
using System.Xml;
using ClosedXML.Excel;

namespace MetricBreak.Api.Investigations;

internal static class WorkbookText
{
    internal static string XmlSafe(string value)
    {
        var result = new StringBuilder(value.Length);
        for (var i = 0; i < value.Length; i++)
        {
            var ch = value[i];
            if (char.IsHighSurrogate(ch) && i + 1 < value.Length && char.IsLowSurrogate(value[i + 1]))
                result.Append(ch).Append(value[++i]);
            else if (XmlConvert.IsXmlChar(ch))
                result.Append(ch);
        }
        return result.ToString();
    }

    internal static string Truncate(string value, int limit)
    {
        if (value.Length <= limit)
            return value;
        return value[..(char.IsHighSurrogate(value[limit - 1]) ? limit - 1 : limit)];
    }

    internal static void Set(IXLCell cell, string? value)
    {
        var literal = XmlSafe(value ?? "");
        const string suffix = "… [truncated]";
        if (literal.Length > 32766)
            literal = Truncate(literal, 32766 - suffix.Length) + suffix;
        cell.Style.NumberFormat.Format = "@";
        // ClosedXML treats a leading apostrophe as Excel's quote prefix.
        // Explicit quoting preserves literal text, including its own apostrophe.
        cell.Value = literal.Length == 0 ? "" : "'" + literal;
    }
}
