-- Game Learning for Luanti: pure logic.
--
-- No game API here (no `core`), so this file can be read, reviewed and tested on its own:
-- message -> formspec string, formspec fields -> answer, reward sizes, regions, /gl_connect.
-- integrations/luanti/test/logic-port.ts is a line-by-line TypeScript copy with unit tests;
-- change both together.

local M = {}

-- Question kinds the formspecs can draw (sent as capabilities.surface.questionKinds).
M.QUESTION_KINDS = { "multiple-choice", "true-false", "typed", "ordering", "matching" }

-- Longest typed answer the hub accepts.
M.MAX_TEXT = 200

-- Like core.formspec_escape: \ [ ] ; , are special in formspecs.
function M.escape(text)
	text = tostring(text or "")
	return (text:gsub("\\", "\\\\"):gsub("%[", "\\["):gsub("%]", "\\]"):gsub(";", "\\;"):gsub(",", "\\,"))
end

-- Lessons and explanations are Markdown; formspecs show plain text.
function M.plain(markdown)
	local text = tostring(markdown or "")
	text = text:gsub("%[([^%]]*)%]%([^%)]*%)", "%1") -- [text](link) -> text
	text = text:gsub("%*%*", ""):gsub("__", ""):gsub("`", "")
	text = text:gsub("\n#+%s*", "\n"):gsub("^#+%s*", "")
	return text
end

local function trim(s)
	return (tostring(s or ""):gsub("^%s+", ""):gsub("%s+$", ""))
end

-- At most `max` bytes, cut between characters (UTF-8), never inside a letter.
function M.cut(text, max)
	local out = {}
	local size = 0
	for char in tostring(text):gmatch("[%z\1-\127\192-\255][\128-\191]*") do
		if size + #char > max then
			break
		end
		out[#out + 1] = char
		size = size + #char
	end
	return table.concat(out)
end

local TITLES = {
	["player.died"] = "You fell! Answer to recover.",
	["player.rested"] = "A quiet moment: a question.",
	["area.entered"] = "New place, new question.",
	["play.started"] = "Warm-up question.",
}

function M.title(challenge)
	local title = TITLES[challenge.reason] or "A question for you."
	if type(challenge.timeLimitSeconds) == "number" then
		title = title .. " (" .. math.floor(challenge.timeLimitSeconds) .. " s)"
	end
	return title
end

local WIDTH = 12

local function header(height, title, prompt)
	return "formspec_version[4]"
		.. "size[" .. WIDTH .. "," .. height .. "]"
		.. "label[0.5,0.6;" .. M.escape(title) .. "]"
		.. "textarea[0.5,1;" .. (WIDTH - 1) .. ",2.4;;;" .. M.escape(prompt) .. "]"
end

local function dropdown(x, y, w, name, items, selected)
	local escaped = {}
	for i, item in ipairs(items) do
		escaped[i] = M.escape(item)
	end
	return "dropdown[" .. x .. "," .. y .. ";" .. w .. ",0.8;" .. name .. ";"
		.. table.concat(escaped, ",") .. ";" .. selected .. ";true]"
end

-- The question formspec for a "challenge" message, or nil when the kind is unknown.
function M.question_formspec(challenge)
	local view = challenge.view or {}
	local title = M.title(challenge)
	local prompt = view.prompt or ""
	local y = 3.6
	local parts = {}
	if view.kind == "multiple-choice" then
		for i, choice in ipairs(view.choices or {}) do
			parts[#parts + 1] = "button[0.5," .. y .. ";" .. (WIDTH - 1) .. ",0.8;gl_choice_" .. i .. ";"
				.. M.escape(i .. ". " .. choice) .. "]"
			y = y + 1
		end
	elseif view.kind == "true-false" then
		parts[#parts + 1] = "button[0.5," .. y .. ";5.3,0.8;gl_true;True]"
		parts[#parts + 1] = "button[6.2," .. y .. ";5.3,0.8;gl_false;False]"
		y = y + 1
	elseif view.kind == "typed" then
		parts[#parts + 1] = "field[0.5," .. (y + 0.4) .. ";8,0.8;gl_text;Your answer;]"
		parts[#parts + 1] = "field_close_on_enter[gl_text;false]"
		parts[#parts + 1] = "button[8.8," .. (y + 0.4) .. ";2.7,0.8;gl_submit;Answer]"
		y = y + 1.4
	elseif view.kind == "ordering" then
		for i = 1, #(view.items or {}) do
			parts[#parts + 1] = "label[0.5," .. (y + 0.4) .. ";" .. i .. ".]"
			parts[#parts + 1] = dropdown(1.2, y, WIDTH - 1.7, "gl_order_" .. i, view.items, i)
			y = y + 1
		end
		parts[#parts + 1] = "button[8.8," .. y .. ";2.7,0.8;gl_submit;Answer]"
		y = y + 1
	elseif view.kind == "matching" then
		for i, left in ipairs(view.left or {}) do
			parts[#parts + 1] = "label[0.5," .. (y + 0.4) .. ";" .. M.escape(left) .. "]"
			parts[#parts + 1] = dropdown(6, y, WIDTH - 6.5, "gl_pair_" .. i, view.right or {}, i)
			y = y + 1
		end
		parts[#parts + 1] = "button[8.8," .. y .. ";2.7,0.8;gl_submit;Answer]"
		y = y + 1
	else
		return nil
	end
	parts[#parts + 1] = "button_exit[0.5," .. (y + 0.2) .. ";3,0.8;gl_later;Later]"
	return header(y + 1.4, title, prompt) .. table.concat(parts)
end

-- A dropdown's value: its index (index_event), or the item text on old clients.
local function picked(value, items)
	local index = tonumber(value)
	if index and items[index] then
		return items[index]
	end
	for _, item in ipairs(items) do
		if item == value then
			return item
		end
	end
	return nil
end

-- What the player did in the question formspec:
--   { type = "answer", answer = {...} }  an answer for the hub
--   { type = "dismiss" }                 closed it or pressed Later
--   nil                                  nothing to send yet (e.g. an empty typed answer)
function M.parse_answer(challenge, fields)
	local view = challenge.view or {}
	if view.kind == "multiple-choice" then
		for i = 1, #(view.choices or {}) do
			if fields["gl_choice_" .. i] then
				return { type = "answer", answer = { kind = "choice", index = i - 1 } }
			end
		end
	elseif view.kind == "true-false" then
		if fields.gl_true then
			return { type = "answer", answer = { kind = "boolean", value = true } }
		end
		if fields.gl_false then
			return { type = "answer", answer = { kind = "boolean", value = false } }
		end
	elseif view.kind == "typed" then
		if fields.gl_submit or fields.key_enter_field == "gl_text" then
			local text = trim(fields.gl_text)
			if #text > M.MAX_TEXT then
				text = M.cut(text, M.MAX_TEXT)
			end
			if text == "" then
				return nil
			end
			return { type = "answer", answer = { kind = "text", value = text } }
		end
	elseif view.kind == "ordering" and fields.gl_submit then
		local items = {}
		for i = 1, #(view.items or {}) do
			items[i] = picked(fields["gl_order_" .. i], view.items)
			if not items[i] then
				return nil
			end
		end
		return { type = "answer", answer = { kind = "order", items = items } }
	elseif view.kind == "matching" and fields.gl_submit then
		local right = {}
		for i = 1, #(view.left or {}) do
			right[i] = picked(fields["gl_pair_" .. i], view.right or {})
			if not right[i] then
				return nil
			end
		end
		return { type = "answer", answer = { kind = "pairs", right = right } }
	end
	if fields.gl_later or fields.quit then
		return { type = "dismiss" }
	end
	return nil
end

-- The right answer as a line of text.
function M.describe_answer(answer, view)
	answer = answer or {}
	view = view or {}
	if answer.kind == "choice" then
		local choice = (view.choices or {})[(answer.index or 0) + 1]
		return choice or tostring(answer.index)
	elseif answer.kind == "boolean" then
		return answer.value and "True" or "False"
	elseif answer.kind == "text" then
		return tostring(answer.value or "")
	elseif answer.kind == "order" then
		return table.concat(answer.items or {}, " -> ")
	elseif answer.kind == "pairs" then
		local lines = {}
		for i, right in ipairs(answer.right or {}) do
			lines[i] = tostring((view.left or {})[i] or "?") .. " = " .. tostring(right)
		end
		return table.concat(lines, "\n")
	end
	return ""
end

-- The formspec after an answer: right or wrong, the right answer, the explanation.
function M.feedback_formspec(feedback, challenge)
	local view = challenge and challenge.view or {}
	local title
	if feedback.timedOut then
		title = "Time is up."
	elseif feedback.correct then
		title = "Right!"
	else
		title = "Not quite."
	end
	local text = ""
	if not feedback.correct then
		text = "Answer: " .. M.describe_answer(feedback.correctAnswer, view) .. "\n\n"
	end
	text = text .. M.plain(feedback.explanation)
	if feedback.learnMore and feedback.learnMore.body then
		text = text .. "\n\n" .. M.plain(feedback.learnMore.title or "") .. "\n" .. M.plain(feedback.learnMore.body)
	end
	return "formspec_version[4]"
		.. "size[" .. WIDTH .. ",6.6]"
		.. "label[0.5,0.6;" .. M.escape(title) .. "]"
		.. "textarea[0.5,1;" .. (WIDTH - 1) .. ",4.2;;;" .. M.escape(text) .. "]"
		.. "button_exit[4,5.5;4,0.8;gl_ok;OK]"
end

-- A short lesson to read, with Continue (the hub then asks its question).
function M.lesson_formspec(lesson)
	return "formspec_version[4]"
		.. "size[" .. WIDTH .. ",8]"
		.. "label[0.5,0.6;" .. M.escape(lesson.title or "") .. "]"
		.. "textarea[0.5,1;" .. (WIDTH - 1) .. ",5.6;;;" .. M.escape(M.plain(lesson.body)) .. "]"
		.. "button_exit[4,6.9;4,0.8;gl_continue;Continue]"
end

-- How many reward items for an amount of in-game money (currency.grant): at least one.
function M.item_count(amount, per_item, max)
	amount = tonumber(amount) or 0
	per_item = math.max(1, tonumber(per_item) or 25)
	max = math.max(1, tonumber(max) or 5)
	if amount <= 0 then
		return 0
	end
	return math.min(max, math.max(1, math.ceil(amount / per_item)))
end

-- The first item name that exists in the running game, or nil.
function M.pick_item(candidates, registered)
	for _, name in ipairs(candidates) do
		if name and name ~= "" and registered[name] then
			return name
		end
	end
	return nil
end

-- A coarse region of the world, for area.entered: a square of `size` nodes. nil when off.
function M.region(pos, size)
	size = tonumber(size) or 0
	if size <= 0 or type(pos) ~= "table" then
		return nil
	end
	return math.floor(pos.x / size) .. "," .. math.floor(pos.z / size)
end

-- "/gl_connect <port> <token>" -> port, token; or nil and a message.
function M.parse_connect(param)
	local port, token = tostring(param or ""):match("^%s*(%d+)%s+(%S+)%s*$")
	port = tonumber(port)
	if not port or port < 1 or port > 65535 then
		return nil, "Usage: /gl_connect <port> <token> (both are shown in the Game Learning app)"
	end
	if #token < 8 or #token > 256 or not token:match("^[%w%-_]+$") then
		return nil, "That token does not look right: copy it from the Game Learning app."
	end
	return port, token
end

return M
