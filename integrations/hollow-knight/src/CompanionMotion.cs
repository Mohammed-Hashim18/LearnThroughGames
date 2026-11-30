using System;

namespace GameLearning.HollowKnight;

/// <summary>
/// Where the in-game companion floats and how it moves (no Unity code, so it can be unit-tested).
/// It moves in world units (like the Knight); the pixel helpers below (bob, hop, sink, the
/// entrance) are GUI pixels at the current screen size: x to the right, y down from the top.
/// </summary>
internal static class CompanionMotion
{
    /// <summary>Behind the Knight (world units, the side it is not facing).</summary>
    public const float BehindUnits = 1.4f;
    /// <summary>Above the Knight's centre (world units): about level with the top of its horns.</summary>
    public const float AboveUnits = 1.3f;
    /// <summary>The companion's size at 1080p, in pixels (following the Knight).</summary>
    public const float SizeAt1080 = 110f;
    /// <summary>Smaller in the corner, out of the way.</summary>
    public const float CornerScale = 0.7f;
    /// <summary>The corner it stays in (viewport: 0,0 is the bottom left, 1,1 the top right).</summary>
    public const float CornerViewportX = 0.07f;
    public const float CornerViewportY = 0.15f;
    /// <summary>The float: one slow bob up and down, like the overlay's 3.2 s animation.</summary>
    public const float BobSeconds = 3.2f;
    public const float BobAt1080 = 8f;

    /// <summary>
    /// The spring's stiffness (per second) when close: it trails the Knight by about half a
    /// second, like the game's own companions (Grimmchild, the weavers).
    /// </summary>
    public const float FollowOmega = 4.5f;
    /// <summary>When far behind (a dash, a fall) it hurries: this stiffness at CatchUpUnits away.</summary>
    public const float CatchUpOmega = 11f;
    public const float CatchUpUnits = 6f;
    /// <summary>Farther than this in one go (a respawn, a teleport): it vanishes in a puff and reappears.</summary>
    public const float TeleportUnits = 12f;
    /// <summary>It leans into the way it moves: degrees per unit/second, and at most this much.</summary>
    public const float TiltPerSpeed = 1.6f;
    public const float MaxTiltDegrees = 14f;
    /// <summary>A faint trail behind it while it moves faster than this (units/second).</summary>
    public const float TrailMinSpeed = 2f;
    /// <summary>With a question card open it floats this far (0 to 1) toward the card's side.</summary>
    public const float CardPull = 0.7f;

    /// <summary>The point to float to, in world units, from the Knight's position and facing.</summary>
    public static (float X, float Y) TargetWorld(float heroX, float heroY, bool facingRight) =>
        (heroX + (facingRight ? -BehindUnits : BehindUnits), heroY + AboveUnits);

    /// <summary>Unity's screen point (y up from the bottom) as a GUI point (y down from the top).</summary>
    public static (float X, float Y) ScreenToGui(float x, float y, float screenHeight) => (x, screenHeight - y);

    /// <summary>
    /// One step of a critically damped spring (no bounce, no overshoot from rest), solved exactly,
    /// so it is stable at any frame time: a long frame lands it on the target, never past it.
    /// </summary>
    public static (float Position, float Velocity) SpringStep(float position, float velocity, float target, float omega, float deltaSeconds)
    {
        if (!(deltaSeconds > 0f) || float.IsNaN(position) || float.IsNaN(velocity)) return (position, velocity);
        var offset = position - target;
        var decay = (float)Math.Exp(-omega * deltaSeconds);
        var temp = (velocity + omega * offset) * deltaSeconds;
        return (target + (offset + temp) * decay, (velocity - omega * temp) * decay);
    }

    /// <summary>The spring's stiffness for how far it is from where it wants to be: farther, faster.</summary>
    public static float SpringOmega(float distance)
    {
        var t = Clamp01((distance - 1f) / (CatchUpUnits - 1f));
        return FollowOmega + (CatchUpOmega - FollowOmega) * t;
    }

    /// <summary>The Knight moved so far at once that gliding there would look wrong.</summary>
    public static bool IsTeleport((float X, float Y) current, (float X, float Y) target)
    {
        var dx = target.X - current.X;
        var dy = target.Y - current.Y;
        return dx * dx + dy * dy > TeleportUnits * TeleportUnits;
    }

    /// <summary>The lean in degrees (Unity: positive turns counter-clockwise): moving right leans right.</summary>
    public static float Tilt(float velocityX) => Clamp(-velocityX * TiltPerSpeed, -MaxTiltDegrees, MaxTiltDegrees);

    /// <summary>Trail particles per second at this speed (units/second).</summary>
    public static float TrailRate(float speed) => speed < TrailMinSpeed ? 0f : Math.Min(40f, (speed - TrailMinSpeed) * 6f);

    /// <summary>Where the card's side is (viewport x): the side of the screen the companion is on.</summary>
    public static float CardSideViewportX(float selfViewportX) => selfViewportX < 0.5f ? 0.11f : 0.89f;

    /// <summary>Part of the way from a to b (t from 0 to 1).</summary>
    public static (float X, float Y) Toward((float X, float Y) a, (float X, float Y) b, float t)
    {
        t = Clamp01(t);
        return (a.X + (b.X - a.X) * t, a.Y + (b.Y - a.Y) * t);
    }

    /// <summary>Idle: every GlanceEvery seconds it glances the other way for a moment.</summary>
    public const float GlanceEvery = 7f;
    public const float GlanceSeconds = 0.9f;

    /// <summary>Glancing the other way, after `idleSeconds` of quiet (no mood, the Knight still).</summary>
    public static bool Glancing(float idleSeconds) =>
        idleSeconds >= GlanceEvery && idleSeconds % GlanceEvery < GlanceSeconds;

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

    /// <summary>Entrance: it counts as having reached the Knight this close to its place (world units).</summary>
    public const float ReachedUnits = 1.5f;

    /// <summary>
    /// Entrance, where the flight starts: just off the screen at the top corner behind the Knight,
    /// so it flies in toward him. Unity screen pixels (y up from the bottom).
    /// </summary>
    public static (float X, float Y) ApproachStart(bool heroFacingRight, float half, float width, float height) =>
        (heroFacingRight ? -half : width + half, height + half);

    public static bool Reached((float X, float Y) position, (float X, float Y) place)
    {
        var dx = place.X - position.X;
        var dy = place.Y - position.Y;
        return dx * dx + dy * dy <= ReachedUnits * ReachedUnits;
    }

    /// <summary>
    /// Entrance, the change into the game's style (progress 0 to 1): it swells and flashes with soul
    /// light, swaps its look at the peak (halfway), then settles.
    /// </summary>
    public static (float Scale, float Flash, bool NewLook) Change(float progress)
    {
        var t = Clamp01(progress);
        var peak = (float)Math.Sin(Math.PI * t);
        return (1f + 0.3f * peak, peak, t >= 0.5f);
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
