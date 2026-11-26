using System;

namespace GameLearning.HollowKnight;

/// <summary>
/// Where the in-game companion floats and how it moves (no Unity code, so it can be unit-tested).
/// Screen positions here are GUI pixels: x to the right, y down from the top of the screen.
/// </summary>
internal static class CompanionMotion
{
    /// <summary>Behind the Knight (world units, the side it is not facing).</summary>
    public const float BehindUnits = 1.4f;
    /// <summary>Above the Knight's centre (world units): about level with the top of its horns.</summary>
    public const float AboveUnits = 1.3f;
    /// <summary>The companion's size at 1080p, in pixels.</summary>
    public const float SizeAt1080 = 120f;
    /// <summary>How quickly it catches up (per second); higher is snappier.</summary>
    public const float FollowRate = 5f;
    /// <summary>The float: one slow bob up and down, like the overlay's 3.2 s animation.</summary>
    public const float BobSeconds = 3.2f;
    public const float BobAt1080 = 8f;

    /// <summary>The point to float to, in world units, from the Knight's position and facing.</summary>
    public static (float X, float Y) TargetWorld(float heroX, float heroY, bool facingRight) =>
        (heroX + (facingRight ? -BehindUnits : BehindUnits), heroY + AboveUnits);

    /// <summary>Unity's screen point (y up from the bottom) as a GUI point (y down from the top).</summary>
    public static (float X, float Y) ScreenToGui(float x, float y, float screenHeight) => (x, screenHeight - y);

    /// <summary>One smoothing step toward the target that does not depend on the frame rate.</summary>
    public static (float X, float Y) Follow((float X, float Y) current, (float X, float Y) target, float deltaSeconds)
    {
        var k = 1f - (float)Math.Exp(-FollowRate * Math.Max(0f, deltaSeconds));
        return (current.X + (target.X - current.X) * k, current.Y + (target.Y - current.Y) * k);
    }

    /// <summary>
    /// Jump straight to the target instead of gliding: far away (a new room, the camera cut) or
    /// the first frame it is shown.
    /// </summary>
    public static bool ShouldSnap((float X, float Y) current, (float X, float Y) target, float screenHeight)
    {
        var dx = target.X - current.X;
        var dy = target.Y - current.Y;
        var far = screenHeight * 0.45f;
        return dx * dx + dy * dy > far * far;
    }

    /// <summary>The gentle float, in pixels (negative is up).</summary>
    public static float Bob(float seconds, float scale) =>
        -(float)Math.Sin(seconds * 2 * Math.PI / BobSeconds) * BobAt1080 * scale;

    /// <summary>Happy: two little hops in the first second, in pixels (negative is up).</summary>
    public static float Hop(float sinceMood, float scale)
    {
        if (sinceMood < 0f || sinceMood >= 1f) return 0f;
        var t = sinceMood % 0.5f / 0.5f;
        return -(float)Math.Sin(t * Math.PI) * 26f * scale;
    }

    /// <summary>Sad: sinks a little and stays there, in pixels (positive is down).</summary>
    public static float Sink(float sinceMood, float scale)
    {
        var t = Clamp01(sinceMood / 1.2f);
        return EaseOut(t) * 14f * scale;
    }

    /// <summary>Cheering: one spin in the first 0.9 s, in degrees.</summary>
    public static float Spin(float sinceMood)
    {
        if (sinceMood < 0f || sinceMood >= 0.9f) return 0f;
        return EaseOut(sinceMood / 0.9f) * 360f;
    }

    /// <summary>Entrance, drop: from above the top of the screen to its place, with a small bounce.</summary>
    public static float DropY(float progress, float fromY, float toY)
    {
        var t = Clamp01(progress);
        // Ease out with an overshoot, then settle (like the overlay's cubic-bezier(0.3, 1.3, 0.5, 1)).
        const float s = 1.6f;
        var u = t - 1f;
        var eased = 1f + (s + 1f) * u * u * u + s * u * u;
        return fromY + (toY - fromY) * eased;
    }

    /// <summary>Entrance, falling into darkness: how dark (0 normal, 1 black) and how far it sinks.</summary>
    public static (float Darkness, float SinkPixels) Dark(float progress, float scale)
    {
        var t = Clamp01(progress);
        return (EaseOut(t), t * t * 18f * scale);
    }

    /// <summary>Keeps the companion (half its size from its centre) inside the screen.</summary>
    public static (float X, float Y) ClampToScreen((float X, float Y) point, float half, float width, float height) =>
        (Clamp(point.X, half, width - half), Clamp(point.Y, half, height - half));

    /// <summary>Talking: the mouth opens and closes about seven times a second.</summary>
    public static bool MouthOpen(float seconds) => (int)(seconds / 0.14f) % 2 == 0;

    /// <summary>Idle: a short blink every 4.5 s.</summary>
    public static bool Blinking(float seconds) => seconds % 4.5f > 4.35f;

    private static float EaseOut(float t) => 1f - (1f - t) * (1f - t);

    private static float Clamp01(float t) => t < 0f ? 0f : t > 1f ? 1f : t;

    private static float Clamp(float v, float min, float max) => max < min ? (min + max) / 2f : v < min ? min : v > max ? max : v;
}

/// <summary>The companion's pictures (art/companion-NAME.png, embedded in the DLL).</summary>
internal static class CompanionArt
{
    public static readonly string[] Names =
    {
        "idle", "blink", "happy", "sad", "thinking", "talking", "talking-closed", "cheering", "reveal", "general",
    };

    /// <summary>The picture for a mood at this moment (blinks, a moving mouth).</summary>
    public static string For(CompanionMood mood, float seconds) => mood switch
    {
        CompanionMood.Happy => "happy",
        CompanionMood.Sad => "sad",
        CompanionMood.Thinking => "thinking",
        CompanionMood.Talking => CompanionMotion.MouthOpen(seconds) ? "talking" : "talking-closed",
        CompanionMood.Cheering => "cheering",
        _ => CompanionMotion.Blinking(seconds) ? "blink" : "idle",
    };
}
