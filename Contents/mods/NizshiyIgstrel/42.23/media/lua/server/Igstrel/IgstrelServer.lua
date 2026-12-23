-- Nizshiy: Igstrel - server-side entry point (M1 skeleton).
-- Loaded on dedicated server and in singleplayer (isServer() is true in SP).

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelEnergy"

IgstrelServer = IgstrelServer or {}

if IgstrelServer.booted then
    return IgstrelServer
end
IgstrelServer.booted = true

local PREFIX = "[Igstrel] "

local function log(message)
    print(PREFIX .. tostring(message))
end

IgstrelServer.log = log

log("server lua-load ok mod=" .. tostring(IgstrelConfig.MOD_ID)
    .. " version=" .. tostring(IgstrelConfig.VERSION)
    .. " isClient=" .. tostring(isClient())
    .. " isServer=" .. tostring(isServer()))

-- M1: command envelope is documented in MOD0_CHECKLIST D3; handlers are added in Mod-1.
if Events and Events.OnClientCommand then
    Events.OnClientCommand.Add(function(module, command, player, args)
        if module ~= IgstrelConfig.MOD_ID then
            return
        end
        if command == "probe" then
            log("probe command player=" .. tostring(player))
        end
    end)
end

return IgstrelServer
