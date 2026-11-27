-- Game Learning for Luanti: talks to the Game Learning app over its HTTP bridge.
--
-- Luanti mods cannot open WebSockets, so this uses the hub's HTTP bridge (docs/PROTOCOL.md,
-- "HTTP bridge for games without WebSockets"): POST /game/hello once, then GET /game/poll about
-- every second, and POST for events, answers and effect results. Every reply is
-- { "messages": [...] }. Nothing here may crash the game: every HTTP or JSON error is logged and
-- the connection is tried again later.

local Hub = {}
Hub.__index = Hub

local RETRY_SECONDS = 5
local BAD_TOKEN_RETRY_SECONDS = 30

-- deps:
--   http           the table from core.request_http_api()
--   encode(value)  -> string or nil   (core.write_json)
--   decode(string) -> value or nil    (core.parse_json)
--   log(level, text)
--   now()          -> seconds          (os.time or core.get_us_time based)
--   hello()        -> the game's hello message (without the token)
--   config()       -> port, token      (nil when not set up yet)
--   on_message(message)                every message from the hub
--   on_status(status, detail)          "connected", "offline", "bad-token"
function Hub.new(deps)
	local self = setmetatable({}, Hub)
	self.deps = deps
	self.session = nil
	self.busy = false
	self.next_hello = 0
	self.status = "offline"
	return self
end

function Hub:connected()
	return self.session ~= nil
end

function Hub:set_status(status, detail)
	if self.status ~= status then
		self.status = status
		pcall(self.deps.on_status, status, detail)
	end
end

-- Forget the session (e.g. after /gl_connect): the next step says hello again.
function Hub:reset()
	self.session = nil
	self.next_hello = 0
	self:set_status("offline")
end

function Hub:handle_reply(path, res)
	local deps = self.deps
	if not res or not res.succeeded or (res.code or 0) == 0 then
		-- The app is not running (or not on this port).
		if self.session then
			deps.log("action", "[game_learning] lost the Game Learning app; retrying")
		end
		self.session = nil
		self.next_hello = deps.now() + RETRY_SECONDS
		self:set_status("offline")
		return
	end
	local ok, body = pcall(deps.decode, res.data or "")
	local messages = ok and type(body) == "table" and body.messages or {}
	if type(messages) ~= "table" then
		messages = {}
	end
	if res.code == 401 then
		self.session = nil
		self.next_hello = deps.now() + BAD_TOKEN_RETRY_SECONDS
		self:set_status("bad-token")
		return
	end
	if res.code == 404 and path ~= "/game/hello" then
		-- The app restarted or our session timed out: say hello again at once.
		self.session = nil
		self.next_hello = 0
		self:set_status("offline")
		return
	end
	for _, message in ipairs(messages) do
		if type(message) == "table" then
			if message.type == "welcome" and type(message.sessionId) == "string" then
				self.session = message.sessionId
				self:set_status("connected")
			end
			if message.type == "error" then
				deps.log("warning", "[game_learning] the app said: " .. tostring(message.message))
			end
			local handled, err = pcall(deps.on_message, message)
			if not handled then
				deps.log("error", "[game_learning] could not handle a " .. tostring(message.type)
					.. " message: " .. tostring(err))
			end
		end
	end
end

-- One HTTP request. `body` is a Lua table (sent as JSON) or nil for GET.
function Hub:request(path, body, done)
	local deps = self.deps
	local port, token = deps.config()
	if not port or not token then
		if done then
			done()
		end
		return false
	end
	local data
	if body ~= nil then
		local ok, encoded = pcall(deps.encode, body)
		if not ok or type(encoded) ~= "string" then
			deps.log("error", "[game_learning] could not write JSON for " .. path)
			if done then
				done()
			end
			return false
		end
		data = encoded
	end
	local headers = {
		"Content-Type: application/json",
		"Authorization: Bearer " .. token,
	}
	if self.session then
		headers[#headers + 1] = "X-Game-Learning-Session: " .. self.session
	end
	local request = {
		url = "http://127.0.0.1:" .. port .. path,
		method = body ~= nil and "POST" or "GET",
		timeout = 5,
		extra_headers = headers,
	}
	if data then
		request.data = data
	end
	local ok, err = pcall(deps.http.fetch, request, function(res)
		local handled, problem = pcall(self.handle_reply, self, path, res)
		if not handled then
			deps.log("error", "[game_learning] bad reply from the app: " .. tostring(problem))
		end
		if done then
			pcall(done)
		end
	end)
	if not ok then
		deps.log("error", "[game_learning] HTTP request failed: " .. tostring(err))
		if done then
			done()
		end
		return false
	end
	return true
end

-- Sends a game message (event, answer, effect.result…) on the route that takes it.
local ROUTES = {
	event = "/game/event",
	["effect.result"] = "/game/effect-result",
	answer = "/game/answer",
	dismiss = "/game/answer",
	["lesson.done"] = "/game/answer",
	["hint.request"] = "/game/answer",
	["break.skip"] = "/game/answer",
}

function Hub:send(message)
	if not self.session then
		return false
	end
	return self:request(ROUTES[message.type] or "/game/message", message)
end

-- Called about every second: hello when not connected, otherwise poll.
function Hub:step()
	if self.busy then
		return
	end
	local deps = self.deps
	local port, token = deps.config()
	if not port or not token then
		return
	end
	local finish = function()
		self.busy = false
	end
	if self.session then
		self.busy = self:request("/game/poll", nil, finish)
	elseif deps.now() >= self.next_hello then
		local hello = deps.hello()
		hello.token = token
		self.next_hello = deps.now() + RETRY_SECONDS
		self.busy = self:request("/game/hello", hello, finish)
	end
end

-- Ends the session at once (the world is shutting down). Best effort.
function Hub:bye()
	if self.session then
		self:request("/game/bye", { type = "bye" })
		self.session = nil
	end
end

return Hub
