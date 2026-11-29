#nullable enable
using System.Linq;
using Newtonsoft.Json.Linq;

namespace GameLearning.Core;

/// <summary>A line for Terraria's chat, and its colour (r, g, b).</summary>
public readonly record struct ChatLine(string Text, byte R, byte G, byte B);

/// <summary>
/// Short chat lines for hub messages, so the player notices them while playing. The question
/// itself is on the card drawn in the game (QuestionCard), or on the overlay or the phone.
///
/// Terraria's own font has no Arabic letters (they would show as boxes), so text in a script the
/// font cannot draw is not printed: the line points to the overlay instead.
/// </summary>
public static class ChatLines
{
    private static readonly (byte, byte, byte) Gold = (255, 215, 90);
    private static readonly (byte, byte, byte) Green = (120, 230, 120);
    private static readonly (byte, byte, byte) Soft = (200, 200, 255);

    /// <summary>True when Terraria's font can draw the text (Latin letters, digits, punctuation).</summary>
    public static bool Drawable(string text) => text.All(c => c < 0x0250 || (c >= 0x2000 && c <= 0x206F));

    public static ChatLine? For(JObject message)
    {
        switch ((string?)message["type"])
        {
            case "challenge":
                return Line("[Game Learning] A question is waiting: answer on the overlay or your phone.", Gold);
            case "feedback":
            {
                var correct = (bool?)message["correct"] ?? false;
                return correct
                    ? Line("[Game Learning] Right!", Green)
                    : Line("[Game Learning] Not this time: the right answer is on the overlay.", Soft);
            }
            case "fact":
            {
                var text = ((string?)message["text"] ?? "").Trim();
                if (text.Length == 0) return null;
                return Drawable(text)
                    ? Line("Did you know? " + text, Soft)
                    : Line("[Game Learning] A fact from your notes is on the overlay.", Soft);
            }
            case "reward":
            {
                if ((string?)message["status"] != "applied") return null;
                var name = (string?)message["name"] ?? "";
                var amount = (double?)message["amount"] ?? 0;
                var what = name switch
                {
                    Rewards.Coins => $"{amount:0} silver",
                    Rewards.HealLife => $"{amount:0} life",
                    Rewards.Ironskin => $"Ironskin for {amount:0} s",
                    Rewards.Regeneration => $"Regeneration for {amount:0} s",
                    _ => null,
                };
                return what == null ? null : Line("[Game Learning] +" + what, Green);
            }
            case "break":
                // Study breaks: questions come on the card as usual; these lines say why.
                return (string?)message["state"] switch
                {
                    "started" => Line("[Game Learning] Study break: answer a few questions, then play on.", Gold),
                    "ended" => Line("[Game Learning] Study break done. Have fun!", Green),
                    _ => null,
                };
            default:
                return null;
        }
    }

    private static ChatLine Line(string text, (byte R, byte G, byte B) c) => new(text, c.R, c.G, c.B);
}
