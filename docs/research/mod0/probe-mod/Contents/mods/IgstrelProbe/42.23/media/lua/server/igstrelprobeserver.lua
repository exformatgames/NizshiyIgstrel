-- Mod-0 probe stand: server side of the network roundtrip test.
-- Loaded on dedicated server and in singleplayer (isServer() is true in SP).

local PREFIX = "IGSTREL_PROBE "

local function probeLog(message)
    print(PREFIX .. tostring(message))
end

probeLog("server lua-load ok isClient=" .. tostring(isClient()) .. " isServer=" .. tostring(isServer()))

Events.OnClientCommand.Add(function(module, command, player, args)
    if module ~= "IgstrelProbe" then
        return
    end
    probeLog("net server got client command=" .. tostring(command)
        .. " player=" .. tostring(player)
        .. " text=" .. tostring(args and args.text)
        .. " value=" .. tostring(args and args.value))
    if player then
        sendServerCommand(player, "IgstrelProbe", "probeReply", {
            text = "reply-from-server",
            value = args and args.value or 0,
        })
        probeLog("net server sent reply to player=" .. tostring(player))
    end
end)
