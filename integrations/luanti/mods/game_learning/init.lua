-- Game Learning for Luanti: questions from your own study material when you die, sleep or explore.
-- Needs the Game Learning app running on this computer, and this mod in `secure.http_mods`.
-- See README.md next to this file.

local core = core or minetest
local modname = core.get_current_modname()
local modpath = core.get_modpath(modname)
local logic = dofile(modpath .. "/logic.lua")
local Hub = dofile(modpath .. "/hub.lua")

local VERSION = "0.1.0"
local storage = core.get_mod_storage()
local settings = core.settings

-- Only works when the player listed the mod in secure.http_mods (the game's opt-in for HTTP).
local http = core.request_http_api and core.request_http_api()

local function setting_number(name, default)
	return tonumber(settings:get("game_learning." .. name)) or default
end

local function log(level, text)
	core.log(level, text)
end

local function tell(name, text)
	if name and core.get_player_by_name(name) then
		core.chat_send_player(name, core.colorize("#ffd34d", "[Game Learning] ") .. text)
	end
end

local function tell_all(text)
	for _, player in ipairs(core.get_connected_players()) do
		tell(player:get_player_name(), text)
	end
end

if not http then
	log("warning", "[game_learning] HTTP is off for this mod: add `secure.http_mods = game_learning`"
		.. " to minetest.conf (Settings > All settings > HTTP mods) and restart.")
	core.register_on_joinplayer(function(player)
		tell(player:get_player_name(), "Not connected: add game_learning to the 'HTTP mods'"
			.. " setting (secure.http_mods), then restart the world. See the mod's README.")
	end)
	return
end

-- ─── Connection ──────────────────────────────────────────────────────────────

-- /gl_connect saves port and token for this world; otherwise the settings are used.
local function config()
	local port = tonumber(storage:get_string("port")) or setting_number("port", 47474)
	local token = storage:get_string("token")
	if token == "" then
		token = settings:get("game_learning.token") or ""
	end
	if not port or token == "" then
		return nil, nil
	end
	return port, token
end

local counter = 0
local function event_id(name)
	counter = counter + 1
	return string.format("%s-%d-%d-%d", name, os.time(), counter, math.random(1, 1e6))
end

local function hello()
	local effects = { "currency.grant", "health.restore", "message.show" }
	local events = { "play.started", "play.stopped", "player.died" }
	if core.global_exists("beds") then
		events[#events + 1] = "player.rested"
	end
	if setting_number("area_size", 256) > 0 then
		events[#events + 1] = "area.entered"
	end
	local game = core.get_game_info and core.get_game_info() or {}
	return {
		type = "hello",
		protocol = "1",
		role = "game",
		integration = { id = "luanti", name = "Luanti mod (game_learning)", version = VERSION },
		game = { id = "luanti", name = "Luanti" .. (game.title and (" (" .. game.title .. ")") or "") },
		capabilities = {
			events = events,
			effects = effects,
			surface = {
				kind = "in-game",
				input = { "keyboard", "mouse" },
				audio = false,
				questionKinds = logic.QUESTION_KINDS,
			},
		},
	}
end

local hub -- set below
local last_player -- who the next question is for (the player whose event caused it)
local playing = false

local function send_event(name, player_name, data)
	if player_name then
		last_player = player_name
	end
	if not hub:connected() then
		return
	end
	local message = { type = "event", id = event_id(name), name = name, at = os.date("!%Y-%m-%dT%H:%M:%SZ") }
	-- core.write_json turns an empty table into null: only send data that has something in it.
	if data and next(data) then
		message.data = data
	end
	hub:send(message)
end

-- ─── Questions, lessons, feedback ───────────────────────────────────────────

local FORM_QUESTION = modname .. ":question"
local FORM_FEEDBACK = modname .. ":feedback"
local FORM_LESSON = modname .. ":lesson"

local current -- { challenge = ..., player = name }
local current_lesson -- { lesson = ..., player = name }
local waiting = {} -- player name -> function that shows a form after respawn

local function target_player()
	if last_player and core.get_player_by_name(last_player) then
		return last_player
	end
	local players = core.get_connected_players()
	return players[1] and players[1]:get_player_name() or nil
end

-- Shows a form now, or after respawn when the player is dead (the death screen is open).
local function show(name, formname, formspec)
	local player = core.get_player_by_name(name)
	if not player then
		return
	end
	if player:get_hp() <= 0 then
		waiting[name] = function()
			core.show_formspec(name, formname, formspec)
		end
		return
	end
	core.show_formspec(name, formname, formspec)
end

local function on_challenge(challenge)
	local name = target_player()
	local formspec = logic.question_formspec(challenge)
	if not name or not formspec then
		hub:send({ type = "dismiss", challengeId = challenge.id })
		return
	end
	current = { challenge = challenge, player = name }
	show(name, FORM_QUESTION, formspec)
end

local function on_feedback(feedback)
	local challenge = current and current.challenge
	local name = current and current.player or target_player()
	if challenge and challenge.id ~= feedback.challengeId then
		return
	end
	current = nil
	if name then
		waiting[name] = nil
		show(name, FORM_FEEDBACK, logic.feedback_formspec(feedback, challenge))
	end
end

local function on_lesson(lesson)
	local name = target_player()
	if not name then
		hub:send({ type = "lesson.done", lessonId = lesson.id })
		return
	end
	current_lesson = { lesson = lesson, player = name }
	show(name, FORM_LESSON, logic.lesson_formspec(lesson))
end

core.register_on_player_receive_fields(function(player, formname, fields)
	local name = player:get_player_name()
	if formname == FORM_QUESTION then
		if not current or current.player ~= name then
			return true
		end
		local action = logic.parse_answer(current.challenge, fields)
		if action and action.type == "answer" then
			hub:send({ type = "answer", challengeId = current.challenge.id, answer = action.answer })
		elseif action and action.type == "dismiss" then
			hub:send({ type = "dismiss", challengeId = current.challenge.id })
			current = nil
		end
		return true
	elseif formname == FORM_LESSON then
		if current_lesson and current_lesson.player == name and (fields.gl_continue or fields.quit) then
			hub:send({ type = "lesson.done", lessonId = current_lesson.lesson.id })
			current_lesson = nil
		end
		return true
	elseif formname == FORM_FEEDBACK then
		return true
	end
	return false
end)

-- ─── Rewards (effects) ──────────────────────────────────────────────────────

local REWARD_ITEMS = {
	"farming:bread", -- Minetest Game
	"default:apple",
	"mcl_farming:bread", -- MineClone / Mineclonia / VoxeLibre
	"mcl_core:apple",
}

-- The reward item: the setting if that item exists in this game, else bread or an apple.
local function reward_item()
	local candidates = { settings:get("game_learning.reward_item") or "" }
	for _, item in ipairs(REWARD_ITEMS) do
		candidates[#candidates + 1] = item
	end
	return logic.pick_item(candidates, core.registered_items)
end

local function apply_effect(effect)
	local name = current and current.player or target_player()
	local player = name and core.get_player_by_name(name)
	local amount = tonumber(effect.params and effect.params.amount) or 0
	if effect.name == "message.show" then
		tell_all(tostring(effect.params and effect.params.text or ""))
		return "applied"
	end
	if not player then
		return "rejected", "no player online"
	end
	if effect.name == "currency.grant" then
		local item = reward_item()
		if not item then
			return "rejected", "no reward item in this game (set game_learning.reward_item)"
		end
		local count = logic.item_count(amount, setting_number("currency_per_item", 25),
			setting_number("max_reward_items", 5))
		local stack = ItemStack(item .. " " .. count)
		local leftover = player:get_inventory():add_item("main", stack)
		if not leftover:is_empty() then
			core.add_item(player:get_pos(), leftover) -- inventory full: drop it at their feet
		end
		local def = core.registered_items[item] or {}
		tell(name, "+" .. count .. " " .. (def.description or item):gsub("\n.*", ""))
		return "applied"
	elseif effect.name == "health.restore" then
		if player:get_hp() <= 0 then
			return "rejected", "the player is dead"
		end
		local max_hp = (player:get_properties() or {}).hp_max or 20
		-- amount is in hearts; Luanti counts half hearts (2 HP = 1 heart).
		player:set_hp(math.min(max_hp, player:get_hp() + math.max(0, amount) * 2))
		return "applied"
	end
	return "rejected", "unknown effect"
end

-- ─── Messages from the app ──────────────────────────────────────────────────

local function on_message(message)
	local kind = message.type
	if kind == "challenge" then
		on_challenge(message)
	elseif kind == "feedback" then
		on_feedback(message)
	elseif kind == "lesson" then
		on_lesson(message)
	elseif kind == "effect" then
		local ok, status, detail = pcall(apply_effect, message)
		if not ok then
			status, detail = "failed", tostring(status)
		end
		local result = { type = "effect.result", effectId = message.id, status = status }
		if detail then
			result.message = detail
		end
		hub:send(result)
	elseif kind == "fact" then
		tell(target_player(), "Did you know? " .. logic.plain(message.text))
	elseif kind == "break" then
		-- Luanti cannot pause (it may be multiplayer): just say what is going on.
		if message.state == "started" then
			tell_all("Study break: answer the questions to keep going.")
		elseif message.state == "ended" then
			tell_all("Study break over. Have fun!")
		end
	end
end

local status_text = {
	connected = "Connected to the Game Learning app.",
	offline = "Not connected to the Game Learning app (is it running?). Retrying…",
	["bad-token"] = "The app refused the token: run /gl_connect with the port and token shown in the app.",
}

hub = Hub.new({
	http = http,
	encode = function(value)
		return core.write_json(value)
	end,
	decode = function(text)
		return core.parse_json(text)
	end,
	log = log,
	now = os.time,
	hello = hello,
	config = config,
	on_message = on_message,
	on_status = function(status)
		log("action", "[game_learning] " .. status)
		if status == "connected" then
			-- The app counts play time and clock questions only while someone plays.
			if #core.get_connected_players() > 0 then
				playing = true
				send_event("play.started")
			end
			tell_all(status_text.connected)
		elseif status == "bad-token" then
			tell_all(status_text["bad-token"])
		end
	end,
})

local function loop()
	local ok, err = pcall(hub.step, hub)
	if not ok then
		log("error", "[game_learning] " .. tostring(err))
	end
	core.after(math.max(0.5, setting_number("poll_seconds", 1)), loop)
end
core.after(1, loop)

core.register_on_shutdown(function()
	pcall(hub.bye, hub)
end)

-- ─── Game events ────────────────────────────────────────────────────────────

core.register_on_joinplayer(function(player)
	local name = player:get_player_name()
	if not playing then
		playing = true
		send_event("play.started", name)
	end
	if not config() then
		tell(name, "Start the Game Learning app, then type /gl_connect <port> <token>"
			.. " (shown in the app's main window under \"Connect another game\").")
	end
end)

core.register_on_leaveplayer(function(player)
	local name = player:get_player_name()
	waiting[name] = nil
	if current and current.player == name then
		hub:send({ type = "dismiss", challengeId = current.challenge.id })
		current = nil
	end
	-- The leaving player is still in the list during this callback.
	if #core.get_connected_players() <= 1 then
		playing = false
		send_event("play.stopped")
	end
end)

core.register_on_dieplayer(function(player)
	send_event("player.died", player:get_player_name())
end)

core.register_on_respawnplayer(function(player)
	local name = player:get_player_name()
	send_event("play.started", name)
	-- A question that came while the death screen was open shows now.
	core.after(0.3, function()
		local pending = waiting[name]
		waiting[name] = nil
		if pending and core.get_player_by_name(name) then
			pending()
		end
	end)
end)

-- Sleeping in a bed (Minetest Game's beds mod): wrap beds.on_rightclick, which the beds call.
if core.global_exists("beds") and type(beds.on_rightclick) == "function" then
	local original = beds.on_rightclick
	beds.on_rightclick = function(pos, player, ...)
		local result = original(pos, player, ...)
		local name = player and player.get_player_name and player:get_player_name()
		-- beds.player[name] is set only when the player really lay down (at night).
		if name and beds.player and beds.player[name] then
			send_event("player.rested", name)
		end
		return result
	end
end

-- A new region of the world (or a teleport): area.entered, checked every few seconds.
local regions = {}
local area_timer = 0
core.register_globalstep(function(dtime)
	area_timer = area_timer + dtime
	if area_timer < 3 then
		return
	end
	area_timer = 0
	local size = setting_number("area_size", 256)
	for _, player in ipairs(core.get_connected_players()) do
		local name = player:get_player_name()
		local region = logic.region(player:get_pos(), size)
		if region and regions[name] and regions[name] ~= region then
			send_event("area.entered", name, { area = region })
		end
		regions[name] = region
	end
end)

-- ─── Chat commands ──────────────────────────────────────────────────────────

core.register_chatcommand("gl_connect", {
	params = "<port> <token>",
	description = "Connect this world to the Game Learning app (port and token are shown in the app)",
	privs = { server = true },
	func = function(_, param)
		local port, token = logic.parse_connect(param)
		if not port then
			return false, token
		end
		storage:set_string("port", tostring(port))
		storage:set_string("token", token)
		hub:reset()
		return true, "Saved. Connecting to the Game Learning app on port " .. port .. "…"
	end,
})

core.register_chatcommand("gl_status", {
	description = "Is this world connected to the Game Learning app?",
	func = function()
		if not config() then
			return true, "Not set up: run /gl_connect <port> <token> (shown in the app)."
		end
		return true, status_text[hub.status] or hub.status
	end,
})
