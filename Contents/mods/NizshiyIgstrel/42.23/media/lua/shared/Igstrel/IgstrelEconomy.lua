-- Nizshiy: Igstrel - internal "System credits" economy (Mod-4, draft prices).
-- Credits are stored per player in player:getModData().IgstrelCredits and are
-- changed only by server-side functions. Prices/payouts are balance data.

require "Igstrel/IgstrelConfig"

IgstrelEconomy = IgstrelEconomy or {}

IgstrelEconomy.STARTING_CREDITS = 500
IgstrelEconomy.PRICE_PER_ENERGY_UNIT = 2      -- credits per 1.0 unit (100 centi) missing, rounded up
IgstrelEconomy.PRICE_PER_ROUND_INVENTORY = 1  -- per round loaded at the station from the player's own ammo stock
IgstrelEconomy.PRICE_PER_ROUND_STATION = 5    -- per round created by the station when the player has none
IgstrelEconomy.MOD_INSTALL_PRICE = 20
IgstrelEconomy.MOD_REMOVE_PRICE = 0
IgstrelEconomy.BODY_SWAP_PRICE = 30
IgstrelEconomy.PRICE_PER_CONDITION = 2        -- credits per 1 restored condition point (before trust)
IgstrelEconomy.SELL_PRICE_PERCENT = 50        -- selling pays this percent of the buy price

-- Station catalog (buy): itemType, price, category.
IgstrelEconomy.CATALOG = {
    { itemType = "NizshiyIgstrel.Igstrel", price = 250, category = "weapon" },
    { itemType = "NizshiyIgstrel.IgstrelMk2", price = 600, category = "weapon" },

    { itemType = "NizshiyIgstrel.IgstrelMagPistol", price = 40, category = "magazine" },
    { itemType = "NizshiyIgstrel.IgstrelMagPistolExt", price = 65, category = "magazine" },
    { itemType = "NizshiyIgstrel.IgstrelMagRifleA", price = 50, category = "magazine" },
    { itemType = "NizshiyIgstrel.IgstrelMagRifleAExt", price = 80, category = "magazine" },
    { itemType = "NizshiyIgstrel.IgstrelMagRifleB", price = 55, category = "magazine" },
    { itemType = "NizshiyIgstrel.IgstrelMagRifleC", price = 60, category = "magazine" },

    { itemType = "NizshiyIgstrel.IgstrelAmmoPistolSimple", price = 2, category = "ammo" },
    { itemType = "NizshiyIgstrel.IgstrelAmmoPistolExplosive", price = 4, category = "ammo" },
    { itemType = "NizshiyIgstrel.IgstrelAmmoPistolIncendiary", price = 4, category = "ammo" },
    { itemType = "NizshiyIgstrel.IgstrelAmmoPistolArmorPiercing", price = 5, category = "ammo" },
    { itemType = "NizshiyIgstrel.IgstrelAmmoRifleASimple", price = 3, category = "ammo" },
    { itemType = "NizshiyIgstrel.IgstrelAmmoRifleAExplosive", price = 5, category = "ammo" },
    { itemType = "NizshiyIgstrel.IgstrelAmmoRifleAIncendiary", price = 5, category = "ammo" },
    { itemType = "NizshiyIgstrel.IgstrelAmmoRifleAArmorPiercing", price = 6, category = "ammo" },
    { itemType = "NizshiyIgstrel.IgstrelAmmoRifleBSimple", price = 4, category = "ammo" },
    { itemType = "NizshiyIgstrel.IgstrelAmmoRifleBExplosive", price = 6, category = "ammo" },
    { itemType = "NizshiyIgstrel.IgstrelAmmoRifleBIncendiary", price = 6, category = "ammo" },
    { itemType = "NizshiyIgstrel.IgstrelAmmoRifleBArmorPiercing", price = 7, category = "ammo" },
    { itemType = "NizshiyIgstrel.IgstrelAmmoRifleCSimple", price = 4, category = "ammo" },
    { itemType = "NizshiyIgstrel.IgstrelAmmoRifleCExplosive", price = 6, category = "ammo" },
    { itemType = "NizshiyIgstrel.IgstrelAmmoRifleCIncendiary", price = 6, category = "ammo" },
    { itemType = "NizshiyIgstrel.IgstrelAmmoRifleCArmorPiercing", price = 7, category = "ammo" },

    { itemType = "NizshiyIgstrel.IgstrelBattery15", price = 80, category = "battery" },
    { itemType = "NizshiyIgstrel.IgstrelBattery30", price = 150, category = "battery" },
    { itemType = "NizshiyIgstrel.IgstrelBattery45", price = 220, category = "battery" },

    { itemType = "NizshiyIgstrel.IgstrelBodyPistolStd", price = 100, category = "body" },
    { itemType = "NizshiyIgstrel.IgstrelBodyPistolDual", price = 180, category = "body" },
    { itemType = "NizshiyIgstrel.IgstrelBodyRifleStd", price = 160, category = "body" },
    { itemType = "NizshiyIgstrel.IgstrelBodyRifleDual", price = 260, category = "body" },

    { itemType = "NizshiyIgstrel.IgstrelModEmitterTuned", price = 60, category = "mod" },
    { itemType = "NizshiyIgstrel.IgstrelModEmitterEco", price = 60, category = "mod" },
    { itemType = "NizshiyIgstrel.IgstrelModEmitterAP", price = 120, category = "mod" },
    { itemType = "NizshiyIgstrel.IgstrelModCoilEfficient", price = 70, category = "mod" },
    { itemType = "NizshiyIgstrel.IgstrelModCoilOverdrive", price = 140, category = "mod" },
    { itemType = "NizshiyIgstrel.IgstrelModBatteryHotSwap", price = 120, category = "mod" },
    { itemType = "NizshiyIgstrel.IgstrelModCaliberRifleB", price = 150, category = "mod" },
    { itemType = "NizshiyIgstrel.IgstrelModCaliberRifleC", price = 220, category = "mod" },
    { itemType = "NizshiyIgstrel.IgstrelModStabilizer", price = 60, category = "mod" },
    { itemType = "NizshiyIgstrel.IgstrelModMuzzle", price = 80, category = "attachment" },
    { itemType = "NizshiyIgstrel.IgstrelModScope", price = 90, category = "attachment" },
    { itemType = "NizshiyIgstrel.IgstrelModStock", price = 80, category = "attachment" },

    { itemType = "NizshiyIgstrel.IgstrelStation", price = 200, category = "station" },
}

function IgstrelEconomy.getCredits(player)
    if not player or type(player.getModData) ~= "function" then
        return 0
    end
    local modData = player:getModData()
    if not modData then
        return 0
    end
    local credits = modData.IgstrelCredits
    if type(credits) ~= "number" then
        credits = IgstrelEconomy.STARTING_CREDITS
        modData.IgstrelCredits = credits
    end
    credits = math.floor(credits)
    if credits < 0 then
        credits = 0
    end
    return credits
end

function IgstrelEconomy.setCredits(player, amount)
    if not player or type(player.getModData) ~= "function" then
        return
    end
    local value = math.floor(tonumber(amount) or 0)
    if value < 0 then
        value = 0
    end
    player:getModData().IgstrelCredits = value
end

function IgstrelEconomy.addCredits(player, delta)
    IgstrelEconomy.setCredits(player, IgstrelEconomy.getCredits(player) + math.floor(tonumber(delta) or 0))
end

function IgstrelEconomy.canAfford(player, amount)
    amount = math.floor(tonumber(amount) or 0)
    return amount <= 0 or IgstrelEconomy.getCredits(player) >= amount
end

function IgstrelEconomy.spendCredits(player, amount)
    amount = math.floor(tonumber(amount) or 0)
    if amount <= 0 then
        return true
    end
    if not IgstrelEconomy.canAfford(player, amount) then
        return false
    end
    IgstrelEconomy.setCredits(player, IgstrelEconomy.getCredits(player) - amount)
    return true
end

function IgstrelEconomy.getEnergyChargeCost(missingCenti)
    local missing = math.floor(tonumber(missingCenti) or 0)
    if missing <= 0 then
        return 0
    end
    return math.floor((missing * IgstrelEconomy.PRICE_PER_ENERGY_UNIT + 99) / 100)
end

-- "System Trust" multiplier for repair prices (SLOT_SYSTEM_PLAN §12.6 / §16.2).
-- Stored per player; 1 until progression changes it.
function IgstrelEconomy.getTrust(player)
    if not player or type(player.getModData) ~= "function" then
        return 1
    end
    local modData = player:getModData()
    if not modData then
        return 1
    end
    local trust = tonumber(modData.IgstrelTrust)
    if trust == nil or trust <= 0 then
        return 1
    end
    return trust
end

function IgstrelEconomy.setTrust(player, value)
    if not player or type(player.getModData) ~= "function" then
        return
    end
    local trust = tonumber(value) or 1
    if trust <= 0 then
        trust = 1
    end
    player:getModData().IgstrelTrust = trust
end

-- Repair price: 2 x restored condition points x trust multiplier (rounded up).
function IgstrelEconomy.getRepairCost(player, missingUnits)
    local missing = math.floor(tonumber(missingUnits) or 0)
    if missing <= 0 then
        return 0
    end
    local trust = IgstrelEconomy.getTrust(player)
    return math.ceil(missing * IgstrelEconomy.PRICE_PER_CONDITION * trust)
end

function IgstrelEconomy.getCatalogEntry(itemType)
    for _, entry in ipairs(IgstrelEconomy.CATALOG) do
        if entry.itemType == itemType then
            return entry
        end
    end
    return nil
end

function IgstrelEconomy.getItemPrice(itemType)
    local entry = IgstrelEconomy.getCatalogEntry(itemType)
    return entry and entry.price or nil
end

function IgstrelEconomy.getSellPrice(itemType)
    local price = IgstrelEconomy.getItemPrice(itemType)
    if not price then
        return nil
    end
    return math.floor(price * IgstrelEconomy.SELL_PRICE_PERCENT / 100)
end

return IgstrelEconomy
