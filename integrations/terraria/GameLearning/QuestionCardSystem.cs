#nullable enable
using System;
using System.Collections.Generic;
using GameLearning.Core;
using Microsoft.Xna.Framework;
using Microsoft.Xna.Framework.Graphics;
using Microsoft.Xna.Framework.Input;
using ReLogic.Graphics;
using Terraria;
using Terraria.GameContent;
using Terraria.ModLoader;
using Terraria.UI;

namespace GameLearning;

/// <summary>
/// Draws the question card (Core/QuestionCard) in Terraria's own blue panels, in the middle of
/// the screen, so questions work in full screen too. Answer with the mouse, 1-4, or T / F.
/// "Later" puts the question away. The answer stays on the card for "Time to read the answer".
/// </summary>
public sealed class QuestionCardSystem : ModSystem
{
    internal static readonly QuestionCard Card = new();

    private static readonly Color Gold = new(255, 215, 90);
    private static readonly Color RightGreen = new(90, 200, 110);
    private static readonly Color WrongRed = new(210, 80, 80);

    /// <summary>Seconds on a clock that runs at the menu and while the game is paused.</summary>
    internal static double Now => Environment.TickCount64 / 1000.0;

    public override void OnWorldUnload()
    {
        if (Card.Dismiss() is { } dismiss) HubSystem.Hub?.Send(dismiss);
        Card.Close();
    }

    public override void ModifyInterfaceLayers(List<GameInterfaceLayer> layers)
    {
        var mouse = layers.FindIndex(l => l.Name == "Vanilla: Mouse Text");
        var layer = new LegacyGameInterfaceLayer("GameLearning: Question card", () =>
        {
            if (Card.Visible) Draw(Main.spriteBatch);
            return true;
        }, InterfaceScaleType.UI);
        layers.Insert(mouse >= 0 ? mouse : layers.Count, layer);
    }

    /// <summary>The hotbar slot when the card opened: number keys answer, they do not switch items.</summary>
    private static int? _heldSlot;

    private static void Draw(SpriteBatch sb)
    {
        var now = Now;
        Card.Tick(now);
        var player = Main.LocalPlayer;
        if (!Card.Visible)
        {
            _heldSlot = null;
            return;
        }
        if (_heldSlot is { } slot) player.selectedItem = slot;
        else _heldSlot = player.selectedItem;

        var font = FontAssets.MouseText.Value;
        var screenW = Main.screenWidth / Main.UIScale;
        var screenH = Main.screenHeight / Main.UIScale;
        var width = (int)Math.Min(720, screenW - 80);
        var inner = width - 48;

        if (Card.Phase == CardPhase.Lesson)
        {
            DrawLesson(sb, font, screenW, screenH, player);
            return;
        }

        var prompt = Utils.WordwrapString(Card.Prompt, font, inner, 8, out var promptLines);
        var explanation = Card.Phase == CardPhase.Feedback && Card.Explanation.Length > 0
            ? Utils.WordwrapString(Card.Explanation, font, inner, 6, out var explanationLines)
            : Array.Empty<string>();
        var lineH = 28;
        var buttonH = 40;
        var height = 24 + 32 + (promptLines + 1) * lineH + 12
            + Card.Options.Length * (buttonH + 8)
            + (Card.Phase == CardPhase.Feedback ? 36 + explanation.Length * lineH : 44) + 16;
        var x = (int)(screenW - width) / 2;
        var y = (int)Math.Max(20, (screenH - height) / 2);
        var card = new Rectangle(x, y, width, height);
        Utils.DrawInvBG(sb, card, new Color(33, 43, 99) * 0.95f);

        var mouse = Main.MouseScreen;
        var clicked = Main.mouseLeft && Main.mouseLeftRelease;
        if (card.Contains(mouse.ToPoint())) player.mouseInterface = true;

        // Title and time left.
        var cy = y + 18;
        Utils.DrawBorderString(sb, QuestionCard.Title(Card.Reason), new Vector2(x + 24, cy), Gold);
        if (Card.SecondsLeft(now) is { } left)
        {
            var text = $"{left} s";
            var size = font.MeasureString(text);
            Utils.DrawBorderString(sb, text, new Vector2(x + width - 24 - size.X, cy), left <= 5 ? WrongRed : Color.White);
        }
        cy += 36;

        for (var i = 0; i < promptLines; i++)
        {
            Utils.DrawBorderString(sb, prompt[i] ?? "", new Vector2(x + 24, cy), Color.White, 1.1f);
            cy += lineH;
        }
        cy += 16;

        // The options.
        int? chosen = null;
        for (var i = 0; i < Card.Options.Length; i++)
        {
            var button = new Rectangle(x + 24, cy, inner, buttonH);
            var hover = Card.Phase == CardPhase.Asking && button.Contains(mouse.ToPoint());
            var color = new Color(63, 82, 151) * 0.9f;
            if (Card.Phase == CardPhase.Feedback && Card.RightOption == i) color = RightGreen;
            else if (Card.Phase != CardPhase.Asking && Card.Picked == i) color = Card.Phase == CardPhase.Feedback ? WrongRed : Gold * 0.7f;
            else if (hover) color = new Color(90, 115, 200);
            Utils.DrawInvBG(sb, button, color);
            var label = $"{i + 1}. {Card.Options[i]}";
            var fitted = Utils.WordwrapString(label, font, inner - 24, 1, out _)[0] ?? label;
            Utils.DrawBorderString(sb, fitted, new Vector2(button.X + 12, button.Y + 10), Color.White);
            if (hover && clicked) chosen = i;
            cy += buttonH + 8;
        }

        if (Card.Phase == CardPhase.Feedback)
        {
            var verdict = Card.TimedOut ? "Time is up" : Card.Correct ? "Right!" : "Not this time";
            Utils.DrawBorderString(sb, verdict, new Vector2(x + 24, cy + 8), Card.Correct ? RightGreen : Gold, 1.1f);
            cy += 36;
            foreach (var line in explanation)
            {
                Utils.DrawBorderString(sb, line ?? "", new Vector2(x + 24, cy), Color.White);
                cy += lineH;
            }
            if (clicked && card.Contains(mouse.ToPoint())) Card.Close();
            return;
        }

        // "Later" (only while the question waits for an answer).
        if (Card.Phase == CardPhase.Asking)
        {
            var later = new Rectangle(x + width - 24 - 120, cy + 4, 120, 32);
            var hoverLater = later.Contains(mouse.ToPoint());
            Utils.DrawInvBG(sb, later, hoverLater ? new Color(90, 115, 200) : new Color(50, 60, 110) * 0.9f);
            Utils.DrawBorderString(sb, "Later", new Vector2(later.X + 34, later.Y + 6), Color.White);
            var hint = Card.Kind == "true-false" ? "Click, or press 1 / 2 (T / F)" : "Click, or press 1-" + Card.Options.Length;
            Utils.DrawBorderString(sb, hint, new Vector2(x + 24, cy + 10), Color.LightGray, 0.85f);
            if (hoverLater && clicked)
            {
                if (Card.Dismiss() is { } dismiss) HubSystem.Hub?.Send(dismiss);
                CompanionSystem.Brain.QuestionGone();
                return;
            }
            chosen ??= KeyOption();
            if (chosen is { } index && Card.Answer(index) is { } answer) HubSystem.Hub?.Send(answer);
        }
    }

    /// <summary>A short lesson: its title and text, then Continue (or Enter) to get the question.</summary>
    private static void DrawLesson(SpriteBatch sb, DynamicSpriteFont font, float screenW, float screenH, Player player)
    {
        var width = (int)Math.Min(760, screenW - 80);
        var inner = width - 48;
        var lineH = 26;
        var lines = new List<string>();
        foreach (var paragraph in Card.Body.Split('\n'))
        {
            if (paragraph.Trim().Length == 0) continue;
            lines.AddRange(Utils.WordwrapString(paragraph.Trim(), font, inner, 40, out var count)[..count]);
            if (lines.Count >= 16) break;
        }
        if (lines.Count > 16) lines = lines.GetRange(0, 16);
        var height = 24 + 36 + lines.Count * lineH + 70;
        var x = (int)(screenW - width) / 2;
        var y = (int)Math.Max(20, (screenH - height) / 2);
        var card = new Rectangle(x, y, width, height);
        Utils.DrawInvBG(sb, card, new Color(33, 43, 99) * 0.95f);
        var mouse = Main.MouseScreen;
        if (card.Contains(mouse.ToPoint())) player.mouseInterface = true;

        var cy = y + 18;
        Utils.DrawBorderString(sb, Card.Prompt, new Vector2(x + 24, cy), Gold, 1.1f);
        cy += 36;
        foreach (var line in lines)
        {
            Utils.DrawBorderString(sb, line ?? "", new Vector2(x + 24, cy), Color.White);
            cy += lineH;
        }
        var go = new Rectangle(x + width - 24 - 160, cy + 14, 160, 36);
        var hover = go.Contains(mouse.ToPoint());
        Utils.DrawInvBG(sb, go, hover ? new Color(90, 115, 200) : new Color(63, 82, 151) * 0.9f);
        Utils.DrawBorderString(sb, "Continue", new Vector2(go.X + 40, go.Y + 8), Color.White);
        Utils.DrawBorderString(sb, "Read, then Continue (Enter) for a question", new Vector2(x + 24, cy + 22), Color.LightGray, 0.85f);
        var enter = Main.keyState.IsKeyDown(Keys.Enter) && !Main.oldKeyState.IsKeyDown(Keys.Enter) && !Main.drawingPlayerChat;
        if ((hover && Main.mouseLeft && Main.mouseLeftRelease) || enter) HubSystem.Hub?.Send(Card.LessonDone());
    }

    /// <summary>A number key (top row or numpad), or T / F, pressed this frame.</summary>
    private static int? KeyOption()
    {
        if (Main.drawingPlayerChat || Main.editSign || Main.editChest) return null;
        bool Pressed(Keys k) => Main.keyState.IsKeyDown(k) && !Main.oldKeyState.IsKeyDown(k);
        for (var i = 0; i < 9; i++)
        {
            if (Pressed(Keys.D1 + i) || Pressed(Keys.NumPad1 + i)) return Card.OptionForKey((char)('1' + i));
        }
        if (Pressed(Keys.T)) return Card.OptionForKey('t');
        if (Pressed(Keys.F)) return Card.OptionForKey('f');
        return null;
    }
}
