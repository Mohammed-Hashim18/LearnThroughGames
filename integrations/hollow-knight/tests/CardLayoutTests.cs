using System.Linq;
using GameLearning.HollowKnight;
using Xunit;

public class CardLayoutTests
{
    private const float Tolerance = 0.01f;

    [Fact]
    public void TextGrowsWithTheScreenAndTheTextSizeSetting()
    {
        Assert.Equal(36, CardLayout.FontSize(CardLayout.PromptSize, CardLayout.Scale(1080), 1f));
        Assert.Equal(72, CardLayout.FontSize(CardLayout.PromptSize, CardLayout.Scale(2160), 1f));
        Assert.Equal(54, CardLayout.FontSize(CardLayout.PromptSize, 1f, 1.5f));
        // The setting is clamped like the card always did (0.5 to 3).
        Assert.Equal(CardLayout.FontSize(20, 1f, 3f), CardLayout.FontSize(20, 1f, 10f));
        Assert.True(CardLayout.FontSize(20, 0.1f, 0.1f) >= 8);
    }

    [Fact]
    public void ArabicLinesAreFurtherApartThanEnglishOnes()
    {
        Assert.True(CardLayout.LineStep(30, CardFont.Arabic) > CardLayout.LineStep(30, CardFont.Body));
        Assert.True(CardLayout.LineStep(30, CardFont.Body) > 30);
    }

    [Fact]
    public void TheCardIsAtMostItsWidthAndNeverWiderThanMostOfTheScreen()
    {
        Assert.Equal(1040f, CardLayout.CardWidth(1920, 1080), 2);
        Assert.Equal(768f, CardLayout.CardWidth(1280, 1080), 2);   // narrow window: 60 % of it
        Assert.Equal(2080f, CardLayout.CardWidth(3840, 2160), 2);  // 4K: everything doubles
    }

    [Fact]
    public void TheCardIsCentredAndRisesIntoPlace()
    {
        var card = CardLayout.Card(1920, 1080, 1000, 400, 0);
        Assert.Equal(460f, card.X, 2);
        Assert.Equal(340f, card.Y, 2);
        Assert.Equal(354f, CardLayout.Card(1920, 1080, 1000, 400, 14).Y, 2);
    }

    [Fact]
    public void LeftToRightChoicesHavePointerThenNumberThenText()
    {
        var inner = new Box(100, 0, 800, 500);
        var (pointer, number, text) = CardLayout.Choice(inner, 200, 80, 40, 1f, rtl: false);
        Assert.True(pointer.Right <= number.X + Tolerance);
        Assert.True(number.Right <= text.X + Tolerance);
        Assert.Equal(inner.Right, text.Right, 2);
        Assert.Equal(200f, text.Y, 2);
        Assert.Equal(80f, text.H, 2);
        // The pointer is centred on the first line.
        Assert.Equal(220f, pointer.Y + pointer.H / 2f, 2);
    }

    [Fact]
    public void ArabicChoicesAreMirrored()
    {
        var inner = new Box(100, 0, 800, 500);
        var (ltrPointer, ltrNumber, ltrText) = CardLayout.Choice(inner, 200, 40, 40, 1f, rtl: false);
        var (pointer, number, text) = CardLayout.Choice(inner, 200, 40, 40, 1f, rtl: true);
        Assert.Equal(inner.X, text.X, 2);
        Assert.True(text.Right <= number.X + Tolerance);
        Assert.True(number.Right <= pointer.X + Tolerance);
        // Same sizes, mirrored around the middle.
        var middle = inner.X + inner.W / 2f;
        Assert.Equal(middle - (ltrPointer.X + ltrPointer.W / 2f), (pointer.X + pointer.W / 2f) - middle, 2);
        Assert.Equal(middle - (ltrNumber.X + ltrNumber.W / 2f), (number.X + number.W / 2f) - middle, 2);
        Assert.Equal(ltrText.W, text.W, 2);
    }

    [Fact]
    public void ChoiceTextLeavesRoomForThePointerAndTheNumber()
    {
        var scale = 1f;
        var card = 1040f;
        Assert.Equal(CardLayout.InnerWidth(card, scale) - CardLayout.Gutter * scale, CardLayout.ChoiceTextWidth(card, scale), 2);
        var (_, _, text) = CardLayout.Choice(new Box(0, 0, CardLayout.InnerWidth(card, scale), 100), 0, 40, 40, scale, false);
        Assert.Equal(CardLayout.ChoiceTextWidth(card, scale), text.W, 2);
    }

    [Fact]
    public void TheGlowSitsBehindTheChosenText()
    {
        var text = new Box(300, 100, 200, 40);
        foreach (var rtl in new[] { false, true })
        {
            var glow = CardLayout.Glow(text, 1f, rtl);
            Assert.True(glow.X < text.X && glow.Right > text.Right, $"rtl={rtl}: {glow}");
            Assert.True(glow.Y < text.Y && glow.Bottom > text.Bottom, $"rtl={rtl}: {glow}");
        }
    }

    [Fact]
    public void NineSliceKeepsTheCornersAndCoversTheCard()
    {
        var dest = new Box(10, 20, 500, 300);
        var pieces = CardLayout.NineSlice(dest, 48, 0.3f);
        Assert.Equal(9, pieces.Count);
        // The pieces cover the card exactly.
        Assert.Equal(dest.W * dest.H, pieces.Sum(p => p.Dest.W * p.Dest.H), 1);
        // Corners are not stretched: 48 x 48 on screen, 0.3 x 0.3 of the texture.
        var topLeft = pieces[0];
        Assert.Equal(48f, topLeft.Dest.W, 2);
        Assert.Equal(48f, topLeft.Dest.H, 2);
        Assert.Equal(0.3f, topLeft.Uv.W, 3);
        // Unity's textures start at the bottom: the top-left piece is the top of the texture.
        Assert.Equal(0.7f, topLeft.Uv.Y, 3);
        var bottomRight = pieces[8];
        Assert.Equal(dest.Right, bottomRight.Dest.Right, 2);
        Assert.Equal(dest.Bottom, bottomRight.Dest.Bottom, 2);
        Assert.Equal(0f, bottomRight.Uv.Y, 3);
        Assert.Equal(1f, bottomRight.Uv.X + bottomRight.Uv.W, 3);
    }

    [Fact]
    public void NineSliceShrinksTheCornersOnATinyCard()
    {
        var pieces = CardLayout.NineSlice(new Box(0, 0, 60, 40), 48, 0.3f);
        Assert.All(pieces, p => Assert.True(p.Dest.W <= 30.01f && p.Dest.H <= 20.01f));
        Assert.Equal(60f * 40f, pieces.Sum(p => p.Dest.W * p.Dest.H), 1);
    }

    [Fact]
    public void TheFleursLieOnTheFramesLines()
    {
        var card = new Box(400, 300, 1000, 500);
        var top = CardLayout.FleurTop(card, 1f);
        Assert.Equal(card.X + card.W / 2f, top.X + top.W / 2f, 2);
        Assert.Equal(card.Y + CardLayout.FrameLine, top.Y + CardLayout.FleurTopLine, 2);
        var bottom = CardLayout.FleurBottom(card, 1f);
        Assert.Equal(card.Bottom - CardLayout.FrameLine, bottom.Y + CardLayout.FleurBottomLine, 2);
        // Never wider than most of a narrow card.
        Assert.True(CardLayout.FleurTop(new Box(0, 0, 300, 200), 1f).W <= 240.01f);
    }

    [Fact]
    public void TheStackAddsGapsOnlyBetweenBlocksThatShow()
    {
        var stack = new CardStack();
        var title = stack.Add(1, 30);
        var empty = stack.Add(0, 40, 100);      // e.g. no clue: no space, no gap
        var prompt = stack.Add(2, 40, 20);
        var spacer = stack.AddHeight(14, 10);
        Assert.Equal(0f, stack.Top(title));
        Assert.Equal(0f, stack.HeightOf(empty));
        Assert.Equal(50f, stack.Top(prompt));     // 30 + gap 20
        Assert.Equal(80f, stack.HeightOf(prompt));
        Assert.Equal(140f, stack.Top(spacer));    // 50 + 80 + gap 10
        Assert.Equal(154f, stack.Height);
        Assert.Equal(4, stack.Count);
    }

    [Fact]
    public void TheFirstBlockHasNoGapAbove()
    {
        var stack = new CardStack();
        stack.Add(0, 30);
        var first = stack.Add(1, 30, 50);
        Assert.Equal(0f, stack.Top(first));
        Assert.Equal(30f, stack.Height);
    }

    [Fact]
    public void FadesInAndOutUnlessMotionIsReduced()
    {
        Assert.Equal(0f, CardLayout.FadeIn(0, false));
        Assert.Equal(0.5f, CardLayout.FadeIn(CardLayout.FadeSeconds / 2, false), 3);
        Assert.Equal(1f, CardLayout.FadeIn(5, false));
        Assert.Equal(1f, CardLayout.FadeIn(0, true));

        Assert.Equal(1f, CardLayout.FadeOut(3, 0.6f, false));
        Assert.Equal(0.5f, CardLayout.FadeOut(0.3f, 0.6f, false), 3);
        Assert.Equal(0f, CardLayout.FadeOut(0, 0.6f, false));
        Assert.Equal(1f, CardLayout.FadeOut(0.1f, 0.6f, true));
        Assert.Equal(0f, CardLayout.FadeOut(-1, 0.6f, true)); // gone is gone
    }

    [Fact]
    public void RisesIntoPlaceUnlessMotionIsReduced()
    {
        Assert.Equal(CardLayout.Rise, CardLayout.RiseOffset(0, 1f, false), 3);
        Assert.Equal(0f, CardLayout.RiseOffset(10, 1f, false), 3);
        Assert.Equal(0f, CardLayout.RiseOffset(0, 1f, true), 3);
        var mid = CardLayout.RiseOffset(CardLayout.FadeSeconds / 2, 1f, false);
        Assert.InRange(mid, 0.01f, CardLayout.Rise - 0.01f);
    }
}
