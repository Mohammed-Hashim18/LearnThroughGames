using System;
using System.Collections.Generic;

namespace GameLearning.HollowKnight;

/// <summary>A rectangle in screen pixels (top-left origin, like Unity's GUI). No game code, so it is unit-tested.</summary>
internal readonly struct Box
{
    public readonly float X, Y, W, H;
    public Box(float x, float y, float w, float h) { X = x; Y = y; W = w; H = h; }
    public float Right => X + W;
    public float Bottom => Y + H;
    public override string ToString() => $"({X:0.#}, {Y:0.#}, {W:0.#} x {H:0.#})";
}

/// <summary>
/// The question card's measurements, in pixels at 1080p (multiplied by <see cref="Scale"/> for the
/// real screen), and the pure layout math the card uses: its size, the 9-slice frame, where each
/// choice, its number and the pointer go (mirrored for Arabic), and the fades. The preview
/// (scripts/hk-card-preview.html) uses the same numbers.
/// </summary>
internal static class CardLayout
{
    // Text sizes (before the player's text size).
    public const float TitleSize = 23f;
    public const float PromptSize = 36f;
    public const float ChoiceSize = 31f;
    public const float BodySize = 29f;
    public const float SmallSize = 20f;
    public const float VerdictSize = 30f;

    // The card.
    public const float MaxWidth = 1040f;
    public const float WidthShare = 0.6f;
    /// <summary>Drawn size of the frame's corners (the 9-slice border).</summary>
    public const float FrameBorder = 48f;
    /// <summary>Where the frame's outer line sits, from the card's edge (14 of the frame's 48).</summary>
    public const float FrameLine = 14f;
    public const float PadX = 78f;
    public const float PadTop = 64f;
    public const float PadBottom = 58f;
    /// <summary>Before each choice: the pointer, then the number (the key that answers it).</summary>
    public const float PointerWidth = 40f;
    public const float PointerHeight = 20f;
    public const float NumberWidth = 34f;
    public const float Gutter = PointerWidth + NumberWidth;

    // Ornaments.
    public const float FleurWidth = 400f;
    public const float FleurTopHeight = 80f;
    /// <summary>The fleur's long lines are this far from its top (they lie on the frame's line).</summary>
    public const float FleurTopLine = 53f;
    public const float FleurBottomHeight = 56f;
    public const float FleurBottomLine = 23f;
    public const float DividerWidth = 360f;
    public const float DividerHeight = 14f;

    // Banners (the fact while loading, the study break).
    public const float BannerMaxWidth = 1200f;
    public const float BannerWidthShare = 0.7f;
    public const float FactSize = 30f;
    public const float BreakSize = 26f;

    /// <summary>Seconds the card takes to fade in (and the banners to fade out).</summary>
    public const float FadeSeconds = 0.25f;
    public const float FactFadeOutSeconds = 0.6f;
    /// <summary>The card rises this far while it fades in.</summary>
    public const float Rise = 14f;

    /// <summary>Line spacing for each font, as a share of the font size (Amiri is tall).</summary>
    public static float LineFactor(CardFont font) => font switch
    {
        CardFont.Arabic => 1.6f,
        CardFont.Title => 1.25f,
        CardFont.Body => 1.28f,
        _ => 1.35f,
    };

    public static float Scale(float screenHeight) => screenHeight / 1080f;

    /// <summary>The font size in pixels: the base size, the screen and the player's text size.</summary>
    public static int FontSize(float baseSize, float scale, float textScale) =>
        Math.Max(8, (int)Math.Round(baseSize * scale * Clamp(textScale, 0.5f, 3f)));

    public static float LineStep(int fontSize, CardFont font) => fontSize * LineFactor(font);

    public static float CardWidth(float screenWidth, float screenHeight)
    {
        var scale = Scale(screenHeight);
        return Math.Min(screenWidth * WidthShare, MaxWidth * scale);
    }

    /// <summary>The width text may use inside the card (choices also leave room for the gutter).</summary>
    public static float InnerWidth(float cardWidth, float scale) => Math.Max(10f, cardWidth - 2 * PadX * scale);

    public static float ChoiceTextWidth(float cardWidth, float scale) => Math.Max(10f, InnerWidth(cardWidth, scale) - Gutter * scale);

    /// <summary>The card centred on the screen, a little higher while it rises in.</summary>
    public static Box Card(float screenWidth, float screenHeight, float width, float height, float rise) =>
        new((screenWidth - width) / 2f, (screenHeight - height) / 2f + rise, width, height);

    /// <summary>
    /// One choice: where the pointer, the number and the text go. Left to right: pointer, number,
    /// text. Arabic mirrors it: text, number, pointer (the pointer on the right, pointing left).
    /// </summary>
    public static (Box Pointer, Box Number, Box Text) Choice(Box inner, float y, float height, float firstLine, float scale, bool rtl)
    {
        var pointerW = PointerWidth * scale;
        var numberW = NumberWidth * scale;
        var pointerH = PointerHeight * scale;
        var pointerY = y + (firstLine - pointerH) / 2f;
        var textW = Math.Max(10f, inner.W - pointerW - numberW);
        if (!rtl)
        {
            return (new Box(inner.X - 6 * scale, pointerY, pointerW, pointerH),
                    new Box(inner.X + pointerW, y, numberW, firstLine),
                    new Box(inner.X + pointerW + numberW, y, textW, height));
        }
        return (new Box(inner.Right - pointerW + 6 * scale, pointerY, pointerW, pointerH),
                new Box(inner.Right - pointerW - numberW, y, numberW, firstLine),
                new Box(inner.X, y, textW, height));
    }

    /// <summary>The soft glow behind the chosen choice: a bit wider and taller than its text.</summary>
    public static Box Glow(Box text, float scale, bool rtl)
    {
        var w = text.W * 0.9f + 80 * scale;
        var x = rtl ? text.Right - w + 30 * scale : text.X - 30 * scale;
        return new Box(x, text.Y - text.H * 0.25f, w, text.H * 1.5f);
    }

    /// <summary>The top fleur: centred, its long lines on the frame's top line.</summary>
    public static Box FleurTop(Box card, float scale, float aspect = FleurTopHeight / FleurWidth)
    {
        var w = Math.Min(FleurWidth * scale, card.W * 0.8f);
        var h = w * aspect;
        var lineAt = h * (FleurTopLine / FleurTopHeight);
        return new Box(card.X + (card.W - w) / 2f, card.Y + FrameLine * scale - lineAt, w, h);
    }

    /// <summary>The bottom fleur: centred, its lines on the frame's bottom line.</summary>
    public static Box FleurBottom(Box card, float scale, float aspect = FleurBottomHeight / FleurWidth)
    {
        var w = Math.Min(FleurWidth * scale, card.W * 0.8f);
        var h = w * aspect;
        var lineAt = h * (FleurBottomLine / FleurBottomHeight);
        return new Box(card.X + (card.W - w) / 2f, card.Bottom - FrameLine * scale - lineAt, w, h);
    }

    public static Box Divider(float centerX, float y, float scale) =>
        new(centerX - DividerWidth * scale / 2f, y, DividerWidth * scale, DividerHeight * scale);

    /// <summary>
    /// 9-slice: the destination and texture rectangles (UV, 0-1, origin bottom-left like Unity)
    /// of the 9 pieces, so corners keep their shape and only edges and middle stretch.
    /// <paramref name="border"/> is the drawn corner size; <paramref name="sourceBorder"/> its share of the texture.
    /// </summary>
    public static List<(Box Dest, Box Uv)> NineSlice(Box dest, float border, float sourceBorder)
    {
        var b = Math.Min(border, Math.Min(dest.W, dest.H) / 2f);
        float[] xs = { dest.X, dest.X + b, dest.Right - b, dest.Right };
        float[] ys = { dest.Y, dest.Y + b, dest.Bottom - b, dest.Bottom };
        float[] us = { 0f, sourceBorder, 1f - sourceBorder, 1f };
        // Unity's texture V goes up; screen Y goes down.
        float[] vs = { 1f, 1f - sourceBorder, sourceBorder, 0f };
        var pieces = new List<(Box, Box)>(9);
        for (var row = 0; row < 3; row++)
        {
            for (var col = 0; col < 3; col++)
            {
                var d = new Box(xs[col], ys[row], xs[col + 1] - xs[col], ys[row + 1] - ys[row]);
                if (d.W <= 0 || d.H <= 0) continue;
                var uv = new Box(us[col], vs[row + 1], us[col + 1] - us[col], vs[row] - vs[row + 1]);
                pieces.Add((d, uv));
            }
        }
        return pieces;
    }

    /// <summary>How visible the card is <paramref name="age"/> seconds after it opened (0-1).</summary>
    public static float FadeIn(float age, bool reduceMotion) =>
        reduceMotion ? 1f : Clamp(age / FadeSeconds, 0f, 1f);

    /// <summary>How visible something is that ends in <paramref name="left"/> seconds (fades out over <paramref name="seconds"/>).</summary>
    public static float FadeOut(float left, float seconds, bool reduceMotion) =>
        left <= 0 ? 0f : reduceMotion ? 1f : Clamp(left / seconds, 0f, 1f);

    /// <summary>The rise while fading in: eased, from <see cref="Rise"/> down to 0.</summary>
    public static float RiseOffset(float age, float scale, bool reduceMotion)
    {
        if (reduceMotion) return 0f;
        var t = Clamp(age / (FadeSeconds * 1.6f), 0f, 1f);
        var eased = 1f - (1f - t) * (1f - t) * (1f - t);
        return (1f - eased) * Rise * scale;
    }

    public static float Clamp(float value, float min, float max) => value < min ? min : value > max ? max : value;
}

/// <summary>Which of the card's fonts a line uses (sizes and spacing differ).</summary>
internal enum CardFont
{
    /// <summary>The game's caps serif (Trajan), for titles.</summary>
    Title,
    /// <summary>The game's book serif (Perpetua), for everything else in English.</summary>
    Body,
    /// <summary>Amiri (bundled), for Arabic.</summary>
    Arabic,
    /// <summary>Unity's default font: when the game's fonts were not found.</summary>
    Fallback,
}

/// <summary>
/// Stacks the card's blocks from top to bottom: each block has a number of lines, a line step
/// and a gap before it. The card's height is the sum; each block's top is known before drawing.
/// </summary>
internal sealed class CardStack
{
    private readonly List<float> _tops = new();
    private readonly List<float> _heights = new();
    private float _height;

    public int Count => _tops.Count;
    public float Height => _height;

    /// <summary>Adds a block and returns its index. Empty blocks (no lines) take no space, not even their gap.</summary>
    public int Add(int lines, float lineStep, float gapBefore = 0f) => AddHeight(lines * lineStep, gapBefore);

    public int AddHeight(float height, float gapBefore = 0f)
    {
        if (height <= 0)
        {
            _tops.Add(_height);
            _heights.Add(0);
            return _tops.Count - 1;
        }
        if (_height > 0) _height += gapBefore;
        _tops.Add(_height);
        _heights.Add(height);
        _height += height;
        return _tops.Count - 1;
    }

    public float Top(int index) => _tops[index];
    public float HeightOf(int index) => _heights[index];
}
