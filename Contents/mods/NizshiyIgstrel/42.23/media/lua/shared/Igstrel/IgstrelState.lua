-- Nizshiy: Igstrel - weapon state v1 (M1 skeleton).
-- Storage: weapon:getModData().Igstrel (see MODIFICATIONS 2 "Состояние v1").

require "Igstrel/IgstrelConfig"

IgstrelState = IgstrelState or {}

IgstrelState.CURRENT_VERSION = 1

function IgstrelState.get(weapon)
    if not weapon then
        return nil
    end
    local modData = weapon:getModData()
    if not modData then
        return nil
    end
    return modData.Igstrel
end

-- M1 placeholder: Mod-1 will fill normalization, defaults and migrations.
function IgstrelState.normalize(weapon)
    return IgstrelState.get(weapon)
end

return IgstrelState
