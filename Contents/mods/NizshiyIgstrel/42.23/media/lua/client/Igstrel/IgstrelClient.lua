-- Nizshiy: Igstrel - client-side entry point (M1 skeleton).
-- UI / client requests are added in Mod-1..Mod-4; no gameplay logic here yet.

require "Igstrel/IgstrelConfig"

IgstrelClient = IgstrelClient or {}

if IgstrelClient.booted then
    return IgstrelClient
end
IgstrelClient.booted = true

local PREFIX = "[Igstrel] "

local function log(message)
    print(PREFIX .. tostring(message))
end

IgstrelClient.log = log

log("client lua-load ok mod=" .. tostring(IgstrelConfig.MOD_ID)
    .. " version=" .. tostring(IgstrelConfig.VERSION)
    .. " isClient=" .. tostring(isClient())
    .. " isServer=" .. tostring(isServer()))

return IgstrelClient
