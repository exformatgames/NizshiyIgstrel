-- Offline regression tests for IgstrelPacks (protocol v2).
-- The host preloads the base shared modules and IgstrelPacks, sets global CASE
-- and runs this file once per case in a fresh Lua environment.
-- See tools/igstrel-pack/test/lua/README.md for the Kahlua runner.

local function check(condition, message)
    if not condition then
        error(message or "check failed", 2)
    end
end

local function contains(list, value)
    for _, entry in ipairs(list or {}) do
        if entry == value then
            return true
        end
    end
    return false
end

local function issueWith(report, severity, code)
    for _, issue in ipairs(report.issues) do
        if issue.severity == severity and issue.code == code then
            return issue
        end
    end
    return nil
end

local function newMod(id)
    return {
        id = id,
        nameKey = "IGUI_Test_" .. id,
        descriptionKey = "IGUI_TestDesc_" .. id,
        itemType = "NizshiyIgstrel." .. id,
        weight = 0.1,
        slotType = "mod",
        branch = "emitter",
        branchKey = "IGUI_Igstrel_Branch_Emitter",
        requiresAll = {},
        requiresAny = {},
        conflicts = {},
        hotSwap = false,
        fieldTool = "none",
        modifiers = {},
        grants = {},
        stationPrice = 0,
    }
end

local function modPack(id, modId)
    return {
        protocolVersion = 2,
        mods = {
            ORDER = { modId },
            LIST = {
                [modId] = newMod(modId),
            },
        },
    }
end

local function baseCounts()
    return {
        mods = #IgstrelMods.ORDER,
        bodies = #IgstrelBodies.LIST,
        calibers = #IgstrelCalibers.LIST,
        ammo = #IgstrelAmmo.ORDER,
        catalog = #IgstrelEconomy.CATALOG,
    }
end

local cases = {}

function cases.no_packs()
    local before = baseCounts()
    local ok, report = IgstrelPacks.apply()
    check(ok, "empty registry must be ok")
    check(#report.applied == 0 and #report.skipped == 0, "no packs expected")
    check(#report.issues == 0, "no issues expected")
    check(IgstrelPacks.getReport() == report, "getReport returns the last report")

    local ok2, report2 = IgstrelPacks.apply()
    check(ok2 and report2 == report, "apply must be idempotent")
    local after = baseCounts()
    for key, value in pairs(before) do
        check(after[key] == value, "base table changed: " .. key)
    end
end

function cases.apply_mod()
    IgstrelPacks.PackAlpha = modPack("PackAlpha", "IgstrelModPackAlpha")
    local before = #IgstrelMods.ORDER
    local ok, report = IgstrelPacks.apply()
    check(ok, "valid mod pack must apply")
    check(#report.applied == 1 and report.applied[1] == "PackAlpha", "PackAlpha applied")
    check(#report.skipped == 0, "nothing skipped")
    check(IgstrelMods.LIST.IgstrelModPackAlpha ~= nil, "mod entry merged")
    check(#IgstrelMods.ORDER == before + 1, "ORDER extended once")
    check(IgstrelMods.ORDER[#IgstrelMods.ORDER] == "IgstrelModPackAlpha", "mod appended to ORDER")

    local ok2, report2 = IgstrelPacks.apply()
    check(ok2 and report2 == report, "repeat apply returns cached report")
    check(#IgstrelMods.ORDER == before + 1, "repeat apply must not duplicate ORDER")
end

function cases.content_after_mod_pack()
    local baseOk = IgstrelContent.validate()
    check(baseOk, "base content must validate before packs are applied")
    IgstrelPacks.PackContent = modPack("PackContent", "IgstrelModPackContent")
    local ok, report = IgstrelPacks.apply()
    check(ok and #report.applied == 1, "mod pack applied")
    local valid, errors, warnings = IgstrelContent.validate()
    check(valid, "contentCheck must accept a valid merged mod: errors=" .. tostring(errors)
        .. " warnings=" .. tostring(warnings))
    check(errors == 0, "no content errors")
    check(warnings == 0, "no content warnings, got " .. tostring(warnings))
end

function cases.protocol_skip()
    local pack = modPack("PackNext", "IgstrelModPackNext")
    pack.protocolVersion = 1
    IgstrelPacks.PackNext = pack
    local before = #IgstrelMods.ORDER
    local ok, report = IgstrelPacks.apply()
    check(ok, "protocol warning is not an error")
    check(#report.applied == 0 and #report.skipped == 1, "pack skipped")
    check(issueWith(report, "warning", "unsupported_protocol") ~= nil, "warning issued")
    check(IgstrelMods.LIST.IgstrelModPackNext == nil, "data not merged")
    check(#IgstrelMods.ORDER == before, "ORDER untouched")
end

function cases.protocol_missing()
    IgstrelPacks.PackNoVersion = { mods = { LIST = {}, ORDER = {} } }
    local ok, report = IgstrelPacks.apply()
    check(ok, "missing protocol is a warning")
    check(#report.skipped == 1 and report.skipped[1] == "PackNoVersion", "pack skipped")
    check(issueWith(report, "warning", "unsupported_protocol") ~= nil, "warning issued")
end

function cases.collision_pack_atomic()
    local before = #IgstrelMods.ORDER
    local originalNameKey = IgstrelMods.LIST.IgstrelModEmitterTuned.nameKey
    IgstrelPacks.CollisionPack = {
        protocolVersion = 2,
        mods = {
            ORDER = { "IgstrelModPackFresh", "IgstrelModEmitterTuned" },
            LIST = {
                IgstrelModPackFresh = newMod("IgstrelModPackFresh"),
                IgstrelModEmitterTuned = newMod("IgstrelModEmitterTuned"),
            },
        },
    }
    local ok, report = IgstrelPacks.apply()
    check(not ok, "collision must be an error")
    check(#report.applied == 0 and #report.skipped == 1, "whole pack skipped")
    check(issueWith(report, "error", "entity_id_collision") ~= nil, "entity collision reported")
    check(IgstrelMods.LIST.IgstrelModPackFresh == nil, "non-conflicting entry also skipped")
    check(#IgstrelMods.ORDER == before, "ORDER untouched")
    check(IgstrelMods.LIST.IgstrelModEmitterTuned.nameKey == originalNameKey, "base entry untouched")
end

function cases.collision_item_type_across_kinds()
    IgstrelPacks.PackClashType = {
        protocolVersion = 2,
        bodies = {
            LIST = {
                IgstrelBodyPackClashType = {
                    id = "IgstrelBodyPackClashType",
                    itemType = "NizshiyIgstrel.IgstrelModEmitterTuned",
                },
            },
        },
    }
    local ok, report = IgstrelPacks.apply()
    check(not ok, "item type collision is an error")
    check(#report.skipped == 1, "pack skipped")
    check(issueWith(report, "error", "item_type_collision") ~= nil, "item type collision reported")
    check(IgstrelBodies.LIST.IgstrelBodyPackClashType == nil, "body not merged")
end

function cases.sorted_pack_order()
    IgstrelPacks.Zeta = modPack("Zeta", "IgstrelModPackZeta")
    IgstrelPacks.Alpha = modPack("Alpha", "IgstrelModPackAlpha")
    local before = #IgstrelMods.ORDER
    local ok, report = IgstrelPacks.apply()
    check(ok, "both packs apply")
    check(#report.applied == 2, "two applied")
    check(report.applied[1] == "Alpha" and report.applied[2] == "Zeta", "sorted by pack id")
    check(IgstrelMods.ORDER[before + 1] == "IgstrelModPackAlpha", "Alpha mod first")
    check(IgstrelMods.ORDER[before + 2] == "IgstrelModPackZeta", "Zeta mod second")
end

function cases.battery_ok()
    IgstrelPacks.PackBattery = {
        protocolVersion = 2,
        batteries = {
            CAPACITIES = { ["NizshiyIgstrel.IgstrelBattery60Test"] = 6000 },
            ITEM_BY_CAPACITY = { [6000] = "NizshiyIgstrel.IgstrelBattery60Test" },
        },
    }
    local ok, report = IgstrelPacks.apply()
    check(ok, "valid battery applies")
    check(#report.applied == 1, "applied")
    check(IgstrelConfig.BATTERY_CAPACITIES["NizshiyIgstrel.IgstrelBattery60Test"] == 6000, "capacity merged")
    check(IgstrelConfig.BATTERY_ITEM_BY_CAPACITY[6000] == "NizshiyIgstrel.IgstrelBattery60Test", "reverse map merged")
end

function cases.collision_battery_capacity()
    local oldType = IgstrelConfig.BATTERY_ITEM_BY_CAPACITY[3000]
    local before = #IgstrelEconomy.CATALOG
    IgstrelPacks.PackBadBattery = {
        protocolVersion = 2,
        batteries = {
            CAPACITIES = { ["NizshiyIgstrel.IgstrelBatteryClashTest"] = 3000 },
            ITEM_BY_CAPACITY = { [3000] = "NizshiyIgstrel.IgstrelBatteryClashTest" },
        },
        economy = {
            CATALOG = {
                { itemType = "NizshiyIgstrel.IgstrelBatteryClashTest", price = 100, category = "battery" },
            },
        },
    }
    local ok, report = IgstrelPacks.apply()
    check(not ok, "capacity collision is an error")
    check(#report.skipped == 1, "pack skipped")
    check(issueWith(report, "error", "battery_capacity_collision") ~= nil, "capacity collision reported")
    check(IgstrelConfig.BATTERY_ITEM_BY_CAPACITY[3000] == oldType, "base mapping untouched")
    check(IgstrelConfig.BATTERY_CAPACITIES["NizshiyIgstrel.IgstrelBatteryClashTest"] == nil, "capacity entry not merged")
    check(#IgstrelEconomy.CATALOG == before, "catalog untouched")
end

function cases.collision_catalog_item()
    local before = #IgstrelEconomy.CATALOG
    IgstrelPacks.PackBadCatalog = {
        protocolVersion = 2,
        economy = {
            CATALOG = {
                { itemType = "NizshiyIgstrel.IgstrelBattery15", price = 1, category = "battery" },
            },
        },
    }
    local ok, report = IgstrelPacks.apply()
    check(not ok, "duplicate catalog item is an error")
    check(issueWith(report, "error", "catalog_item_collision") ~= nil, "catalog collision reported")
    check(#IgstrelEconomy.CATALOG == before, "catalog untouched")
end

function cases.malformed_pack()
    IgstrelPacks.PackBroken = {
        protocolVersion = 2,
        mods = { ORDER = "not-an-array", LIST = 42 },
    }
    local before = #IgstrelMods.ORDER
    local ok, report = IgstrelPacks.apply()
    check(not ok, "malformed pack reported as error")
    check(#report.skipped == 1, "malformed pack skipped")
    check(issueWith(report, "error", "malformed_pack") ~= nil, "malformed diagnostic present")
    check(#IgstrelMods.ORDER == before, "ORDER untouched")
end

function cases.duplicate_order_entry()
    IgstrelPacks.PackDuplicateOrder = {
        protocolVersion = 2,
        mods = {
            ORDER = { "IgstrelModPackDup", "IgstrelModPackDup" },
            LIST = { IgstrelModPackDup = newMod("IgstrelModPackDup") },
        },
    }
    local ok, report = IgstrelPacks.apply()
    check(not ok, "duplicate ORDER entry is an error")
    check(issueWith(report, "error", "duplicate_order_entry") ~= nil, "duplicate order reported")
    check(IgstrelMods.LIST.IgstrelModPackDup == nil, "pack not merged")
end

function cases.caliber_bundle_ok()
    -- Caliber and magazine are separate entities since the magazine/caliber
    -- split: the caliber has no magazineType, the pack adds a magazine entry.
    IgstrelPacks.PackCaliber = {
        protocolVersion = 2,
        calibers = {
            LIST = {
                PackCal = {
                    id = "PackCal",
                    nameKey = "IGUI_Test_Caliber_PackCal",
                    piercingN = 2,
                    weightPerRound = 0.02,
                    ammoPrefix = "PackCal",
                },
            },
        },
        magazines = {
            ORDER = { "IgstrelMagPackCal" },
            LIST = {
                IgstrelMagPackCal = {
                    id = "IgstrelMagPackCal",
                    itemType = "NizshiyIgstrel.IgstrelMagPackCal",
                    caliberId = "PackCal",
                    capacity = 4,
                    baseWeight = 0.25,
                },
            },
        },
    }
    local ok, report = IgstrelPacks.apply()
    check(ok, "caliber + magazine pack applies")
    check(#report.applied == 1, "applied")
    check(IgstrelCalibers.LIST.PackCal ~= nil, "caliber merged")
    check(IgstrelMagazineTypes.LIST.IgstrelMagPackCal ~= nil, "magazine merged")
    check(IgstrelMagazineTypes.LIST.IgstrelMagPackCal.caliberId == "PackCal", "magazine caliber")
    check(IgstrelMagazineTypes.LIST.IgstrelMagPackCal.capacity == 4, "magazine capacity")
    check(IgstrelMagazineTypes.LIST.IgstrelMagPackCal.baseWeight == 0.25, "magazine weight")
    check(IgstrelMagazineTypes.ORDER[#IgstrelMagazineTypes.ORDER] == "IgstrelMagPackCal", "magazine order")
    check(IgstrelCalibers.MAG_TO_CALIBER == nil, "legacy caliber maps are not merged")
end

function cases.magazine_collision_skips_pack()
    -- A pack magazine whose itemType collides with the base is rejected as a whole.
    IgstrelPacks.PackMagCollision = {
        protocolVersion = 2,
        magazines = {
            ORDER = { "IgstrelMagDup" },
            LIST = {
                IgstrelMagDup = {
                    id = "IgstrelMagDup",
                    itemType = "NizshiyIgstrel.IgstrelMagPistol",
                    caliberId = "Pistol",
                    capacity = 9,
                    baseWeight = 0.5,
                },
            },
        },
    }
    local ok, report = IgstrelPacks.apply()
    check(not ok, "magazine collision is an error")
    check(#report.skipped == 1, "pack skipped")
    check(issueWith(report, "error", "item_type_collision") ~= nil, "item type collision reported")
    check(IgstrelMagazineTypes.LIST.IgstrelMagDup == nil, "magazine not merged")
end

function cases.ammo_type_ok()
    IgstrelPacks.PackAmmoType = {
        protocolVersion = 2,
        ammo = {
            TYPES = { PackSpecial = { id = "PackSpecial", nameKey = "IGUI_Test_Ammo_PackSpecial" } },
            ORDER = { "PackSpecial" },
        },
    }
    local before = #IgstrelAmmo.ORDER
    local ok, report = IgstrelPacks.apply()
    check(ok, "new ammo type applies")
    check(IgstrelAmmo.TYPES.PackSpecial ~= nil, "ammo type merged")
    check(#IgstrelAmmo.ORDER == before + 1 and IgstrelAmmo.ORDER[#IgstrelAmmo.ORDER] == "PackSpecial", "ammo order extended")
end

function cases.collision_ammo_prefix()
    IgstrelPacks.PackBadPrefix = {
        protocolVersion = 2,
        calibers = {
            LIST = {
                PackBadPrefixCal = {
                    id = "PackBadPrefixCal",
                    nameKey = "IGUI_Test_Caliber_BadPrefix",
                    piercingN = 1,
                    weightPerRound = 0.01,
                    ammoPrefix = "Pistol",
                },
            },
        },
    }
    local ok, report = IgstrelPacks.apply()
    check(not ok, "ammo item type collision is an error")
    check(#report.skipped == 1, "pack skipped")
    check(issueWith(report, "error", "item_type_collision") ~= nil, "item type collision reported")
    check(IgstrelCalibers.LIST.PackBadPrefixCal == nil, "caliber not merged")
end

local name = CASE
local testFunction = cases[name]
if testFunction == nil then
    error("unknown case: " .. tostring(name))
end
testFunction()
print("case ok: " .. name)
