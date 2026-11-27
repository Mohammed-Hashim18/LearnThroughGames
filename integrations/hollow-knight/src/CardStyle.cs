using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

namespace GameLearning.HollowKnight;

/// <summary>
/// The look of the question card, in Hollow Knight's style: the game's own fonts (Trajan for
/// titles, Perpetua for text), Amiri for Arabic (bundled: the game's fonts have no Arabic
/// letters), a dark translucent card with a thin pale frame and fleurs (art/card-*.png, an
/// original drawing; the game's own dialogue fleurs when they can be found), the pointer beside
/// the chosen line and a soft glow.
///
/// Everything is loaded defensively: whatever fails is logged once and the card falls back to
/// Unity's default font and plain textures, so a question can always be shown.
/// </summary>
internal sealed class CardStyle
{
    /// <summary>Use the game's own dialogue fleurs when they are loaded (our own drawing otherwise).</summary>
    private const bool UseGameOrnaments = true;

    private readonly Action<string> _log;
    private bool _loaded;
    private bool _gameFontsFound;
    private int _fontSearches;
    private float _nextFontSearch;
    /// <summary>The menu loads the game's fonts; look again now and then, but not forever.</summary>
    private const int MaxFontSearches = 20;
    private const float FontSearchEvery = 3f;

    /// <summary>Goes up when the fonts change (the card then wraps its lines again).</summary>
    public int Version { get; private set; }

    public Font? TitleFont { get; private set; }
    public Font? BodyFont { get; private set; }
    public Font? ArabicFont { get; private set; }

    public Texture2D? Frame { get; private set; }
    public Texture2D? FleurTop { get; private set; }
    public Texture2D? FleurBottom { get; private set; }
    public Texture2D? Pointer { get; private set; }
    public Texture2D? Divider { get; private set; }
    public Texture2D? Glow { get; private set; }
    public Texture2D White { get; private set; } = null!;
    public Texture2D Black { get; private set; } = null!;

    /// <summary>The game's own fleurs (a sprite in one of its atlases), when found.</summary>
    private Sprite? _gameFleurTop;
    private Sprite? _gameFleurBottom;

    private readonly Dictionary<(Font? Font, int Size), GUIStyle> _styles = new();

    public CardStyle(Action<string> log) => _log = log;

    /// <summary>Loads fonts and art the first time; looks for the game's fonts again until it finds them.</summary>
    public void EnsureLoaded()
    {
        if (!_loaded)
        {
            _loaded = true;
            White = Solid(Color.white);
            Black = Solid(Color.black);
            Frame = Art("frame");
            FleurTop = Art("fleur-top");
            FleurBottom = Art("fleur-bottom");
            Pointer = Art("pointer");
            Divider = Art("divider");
            Glow = Art("glow");
            ArabicFont = LoadArabicFont();
            Version++;
            if (UseGameOrnaments) FindGameOrnaments();
        }
        if (!_gameFontsFound && _fontSearches < MaxFontSearches && Time.realtimeSinceStartup >= _nextFontSearch)
        {
            _fontSearches++;
            _nextFontSearch = Time.realtimeSinceStartup + FontSearchEvery;
            FindGameFonts();
            if (!_gameFontsFound && _fontSearches == MaxFontSearches) _log("card: the game's fonts were not found; using the default font");
        }
    }

    /// <summary>The font for a kind of line, or null for Unity's default font.</summary>
    public Font? FontFor(CardFont kind) => kind switch
    {
        CardFont.Title => TitleFont,
        CardFont.Body => BodyFont,
        CardFont.Arabic => ArabicFont,
        _ => null,
    };

    /// <summary>Which font a line in this language uses for titles or text.</summary>
    public CardFont Pick(bool arabic, bool title)
    {
        if (arabic) return ArabicFont != null ? CardFont.Arabic : CardFont.Fallback;
        if (title) return TitleFont != null ? CardFont.Title : BodyFont != null ? CardFont.Body : CardFont.Fallback;
        return BodyFont != null ? CardFont.Body : CardFont.Fallback;
    }

    /// <summary>A label style for a font and pixel size (cached).</summary>
    /// <summary>True after a drawing error: Unity's default font, a plain dark card, no ornaments.</summary>
    public bool Plain { get; private set; }

    public void UsePlainLook()
    {
        Plain = true;
        TitleFont = BodyFont = ArabicFont = null;
        Frame = FleurTop = FleurBottom = Pointer = Divider = Glow = null;
        _gameFleurTop = _gameFleurBottom = null;
        _gameFontsFound = true; // stop looking
        _styles.Clear();
        Version++;
    }

    public GUIStyle Style(CardFont kind, int size)
    {
        var font = FontFor(kind);
        if (_styles.TryGetValue((font, size), out var style) && style != null) return style;
        style = new GUIStyle(GUI.skin.label)
        {
            fontSize = size,
            wordWrap = false,
            richText = false,
            clipping = TextClipping.Overflow,
            padding = new RectOffset(0, 0, 0, 0),
            margin = new RectOffset(0, 0, 0, 0),
        };
        if (font != null) style.font = font;
        _styles[(font, size)] = style;
        return style;
    }

    // ── Drawing helpers ────────────────────────────────────────────────────────

    public static Rect R(Box b) => new(b.X, b.Y, b.W, b.H);

    /// <summary>Text in a colour, multiplied by <paramref name="alpha"/> (the fade).</summary>
    public static void Text(Box box, string line, GUIStyle style, TextAnchor anchor, Color color, float alpha, bool shadow = false)
    {
        style.alignment = anchor;
        if (shadow)
        {
            style.normal.textColor = new Color(0f, 0f, 0f, 0.75f * alpha * color.a);
            var offset = Mathf.Max(1f, style.fontSize / 18f);
            GUI.Label(new Rect(box.X + offset, box.Y + offset, box.W, box.H), line, style);
        }
        style.normal.textColor = new Color(color.r, color.g, color.b, color.a * alpha);
        GUI.Label(R(box), line, style);
    }

    /// <summary>A texture tinted by <paramref name="color"/>; mirrored left-right when asked (the pointer in Arabic).</summary>
    public static void Image(Box box, Texture? texture, Color color, bool mirror = false)
    {
        if (texture == null) return;
        var before = GUI.color;
        GUI.color = color;
        if (mirror) GUI.DrawTextureWithTexCoords(R(box), texture, new Rect(1f, 0f, -1f, 1f));
        else GUI.DrawTexture(R(box), texture, ScaleMode.StretchToFill, true);
        GUI.color = before;
    }

    /// <summary>The card's frame (9-slice), or a plain dark card if the art is missing.</summary>
    public void Panel(Box card, float scale, bool highContrast, float alpha)
    {
        if (highContrast || Frame == null)
        {
            // High contrast: solid black and a white line.
            Image(card, Black, new Color(1f, 1f, 1f, (highContrast ? 1f : 0.9f) * alpha));
            var line = Mathf.Max(2f, 2f * scale);
            var inset = CardLayout.FrameLine * scale;
            var c = new Color(1f, 1f, 1f, alpha);
            Image(new Box(card.X + inset, card.Y + inset, card.W - 2 * inset, line), White, c);
            Image(new Box(card.X + inset, card.Bottom - inset - line, card.W - 2 * inset, line), White, c);
            Image(new Box(card.X + inset, card.Y + inset, line, card.H - 2 * inset), White, c);
            Image(new Box(card.Right - inset - line, card.Y + inset, line, card.H - 2 * inset), White, c);
            return;
        }
        var before = GUI.color;
        GUI.color = new Color(1f, 1f, 1f, alpha);
        // The frame PNG is 320 px for 160 units with 48-unit corners: the corners are 48/160 of it.
        foreach (var (dest, uv) in CardLayout.NineSlice(card, CardLayout.FrameBorder * scale, 48f / 160f))
        {
            GUI.DrawTextureWithTexCoords(R(dest), Frame, new Rect(uv.X, uv.Y, uv.W, uv.H));
        }
        GUI.color = before;
    }

    /// <summary>The fleurs on the card's top and bottom lines: the game's own when found.</summary>
    public void Fleurs(Box card, float scale, float alpha)
    {
        var tint = new Color(1f, 1f, 1f, alpha);
        if (_gameFleurTop != null && _gameFleurBottom != null && DrawSprite(card, scale, tint)) return;
        Image(CardLayout.FleurTop(card, scale), FleurTop, tint);
        Image(CardLayout.FleurBottom(card, scale), FleurBottom, tint);
    }

    private bool DrawSprite(Box card, float scale, Color tint)
    {
        try
        {
            var top = _gameFleurTop!;
            var bottom = _gameFleurBottom!;
            var topBox = CardLayout.FleurTop(card, scale, top.rect.height / top.rect.width);
            // The game's fleurs are centred on their line.
            topBox = new Box(topBox.X, card.Y + CardLayout.FrameLine * scale - topBox.H / 2f, topBox.W, topBox.H);
            var bottomBox = CardLayout.FleurBottom(card, scale, bottom.rect.height / bottom.rect.width);
            bottomBox = new Box(bottomBox.X, card.Bottom - CardLayout.FrameLine * scale - bottomBox.H / 2f, bottomBox.W, bottomBox.H);
            DrawSprite(topBox, top, tint);
            DrawSprite(bottomBox, bottom, tint);
            return true;
        }
        catch (Exception e)
        {
            _log($"card: the game's fleurs cannot be drawn ({e.Message}); using our own");
            _gameFleurTop = null;
            _gameFleurBottom = null;
            return false;
        }
    }

    private static void DrawSprite(Box box, Sprite sprite, Color tint)
    {
        var texture = sprite.texture;
        var r = sprite.textureRect;
        var uv = new Rect(r.x / texture.width, r.y / texture.height, r.width / texture.width, r.height / texture.height);
        var before = GUI.color;
        GUI.color = tint;
        GUI.DrawTextureWithTexCoords(R(box), texture, uv);
        GUI.color = before;
    }

    // ── Loading ────────────────────────────────────────────────────────────────

    /// <summary>The game's fonts: the Modding API keeps them (MenuResources); otherwise look them up by name.</summary>
    private void FindGameFonts()
    {
        try
        {
            Font? title = null, body = null;
            try
            {
                title = Modding.Menu.MenuResources.TrajanBold;
                body = Modding.Menu.MenuResources.Perpetua;
            }
            catch (Exception e)
            {
                _log($"card: MenuResources fonts not available ({e.Message})");
            }
            var all = Resources.FindObjectsOfTypeAll<Font>().Where(f => f != null).ToArray();
            title ??= ByName(all, "TrajanPro-Bold", "Trajan Pro Bold", "TrajanPro-Regular", "Trajan Pro", "Trajan");
            body ??= ByName(all, "Perpetua", "perpetua");
            if (title == null && body == null) return; // the menu has not loaded them yet: try again later
            _gameFontsFound = true;
            _log("card: fonts in the game: " + string.Join(", ", all.Select(f => f.name + (f.dynamic ? "" : " (static)")).Distinct().ToArray()));
            TitleFont = Usable(title, "title");
            BodyFont = Usable(body, "text");
            _styles.Clear();
            Version++;
        }
        catch (Exception e)
        {
            _gameFontsFound = true; // do not try every frame
            _log($"card: could not look for the game's fonts ({e.Message}); using the default font");
        }
    }

    /// <summary>Only dynamic fonts can be drawn at any size by Unity's GUI.</summary>
    private Font? Usable(Font? font, string what)
    {
        if (font == null)
        {
            _log($"card: no game font for the {what}; using the default font");
            return null;
        }
        if (!font.dynamic)
        {
            _log($"card: the game's {font.name} is not a dynamic font; using the default font for the {what}");
            return null;
        }
        _log($"card: {what} font: {font.name}");
        return font;
    }

    private static Font? ByName(Font[] all, params string[] names)
    {
        foreach (var name in names)
        {
            var exact = all.FirstOrDefault(f => string.Equals(f.name, name, StringComparison.OrdinalIgnoreCase));
            if (exact != null) return exact;
        }
        return all.FirstOrDefault(f => names.Any(n => f.name.IndexOf(n, StringComparison.OrdinalIgnoreCase) >= 0));
    }

    /// <summary>
    /// Amiri (SIL OFL 1.1), embedded in the DLL. Unity can make a font from a TTF file on disk
    /// (new Font(path)), so it is written to the temp folder first. If Unity quietly falls back to
    /// its default font instead, the Arabic letters measure the same as the default font's: then
    /// the card keeps the default font (as before) and says so in the log.
    /// </summary>
    private Font? LoadArabicFont()
    {
        try
        {
            var assembly = typeof(CardStyle).Assembly;
            using var stream = assembly.GetManifestResourceStream("GameLearning.fonts.Amiri-Regular.ttf");
            if (stream == null)
            {
                _log("card: Amiri is missing from the DLL; Arabic uses the default font");
                return null;
            }
            using var memory = new MemoryStream();
            stream.CopyTo(memory);
            var bytes = memory.ToArray();
            var folder = Path.Combine(Path.GetTempPath(), "GameLearning");
            Directory.CreateDirectory(folder);
            var path = Path.Combine(folder, "Amiri-Regular-1.003.ttf");
            if (!File.Exists(path) || new FileInfo(path).Length != bytes.Length) File.WriteAllBytes(path, bytes);

            var font = new Font(path);
            const string sample = "ﺍﻟﻌﺮﺑﻴﺔ ﺳﻼﻡ";
            var amiri = new GUIStyle(GUI.skin.label) { font = font, fontSize = 40 };
            var plain = new GUIStyle(GUI.skin.label) { fontSize = 40 };
            var width = amiri.CalcSize(new GUIContent(sample)).x;
            var defaultWidth = plain.CalcSize(new GUIContent(sample)).x;
            if (width <= 0 || Mathf.Abs(width - defaultWidth) < 0.5f)
            {
                _log($"card: Amiri did not load (it measures like the default font: {width:0} px); Arabic uses the default font");
                return null;
            }
            _log($"card: Arabic font: Amiri ({path}; sample {width:0} px, default font {defaultWidth:0} px)");
            return font;
        }
        catch (Exception e)
        {
            _log($"card: Amiri failed to load ({e.Message}); Arabic uses the default font");
            return null;
        }
    }

    /// <summary>The game's dialogue fleurs (last frame of their animation = fully drawn), if loaded.</summary>
    private void FindGameOrnaments()
    {
        try
        {
            var sprites = Resources.FindObjectsOfTypeAll<Sprite>().Where(s => s != null).ToArray();
            var names = sprites.Select(s => s.name)
                .Where(n => n.IndexOf("fleur", StringComparison.OrdinalIgnoreCase) >= 0 || n.IndexOf("cursor", StringComparison.OrdinalIgnoreCase) >= 0)
                .Distinct().OrderBy(n => n).Take(60).ToArray();
            _log("card: ornament sprites in the game: " + (names.Length == 0 ? "none loaded" : string.Join(", ", names)));
            _gameFleurTop = Last(sprites, "dialogue_fleur_top");
            _gameFleurBottom = Last(sprites, "dialogue_fleur_bottom");
            if (_gameFleurTop == null || _gameFleurBottom == null)
            {
                _gameFleurTop = null;
                _gameFleurBottom = null;
                _log("card: the game's dialogue fleurs are not loaded; using our own fleurs");
                return;
            }
            // Sprites packed in an atlas must be rectangles to be drawn with texture coordinates.
            _ = _gameFleurTop.textureRect;
            _ = _gameFleurBottom.textureRect;
            _log($"card: using the game's fleurs {_gameFleurTop.name} and {_gameFleurBottom.name}");
        }
        catch (Exception e)
        {
            _gameFleurTop = null;
            _gameFleurBottom = null;
            _log($"card: could not use the game's fleurs ({e.Message}); using our own");
        }
    }

    private static Sprite? Last(Sprite[] sprites, string prefix) =>
        sprites.Where(s => s.name.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            .OrderBy(s => s.name, StringComparer.Ordinal)
            .LastOrDefault();

    /// <summary>An embedded PNG (GameLearning.art.card-*.png).</summary>
    private Texture2D? Art(string name)
    {
        try
        {
            using var stream = typeof(CardStyle).Assembly.GetManifestResourceStream($"GameLearning.art.card-{name}.png");
            if (stream == null)
            {
                _log($"card art missing: {name}");
                return null;
            }
            using var memory = new MemoryStream();
            stream.CopyTo(memory);
            var texture = new Texture2D(2, 2, TextureFormat.RGBA32, false)
            {
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
            };
            if (!ImageConversion.LoadImage(texture, memory.ToArray(), markNonReadable: true))
            {
                _log($"card art unreadable: {name}");
                return null;
            }
            return texture;
        }
        catch (Exception e)
        {
            _log($"card art {name} failed: {e.Message}");
            return null;
        }
    }

    private static Texture2D Solid(Color color)
    {
        var texture = new Texture2D(1, 1);
        texture.SetPixel(0, 0, color);
        texture.Apply();
        return texture;
    }
}
