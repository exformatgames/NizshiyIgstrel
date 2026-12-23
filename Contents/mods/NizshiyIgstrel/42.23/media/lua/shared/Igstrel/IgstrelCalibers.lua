-- Nizshiy: Igstrel - calibers (M1 data skeleton).

IgstrelCalibers = IgstrelCalibers or {}

IgstrelCalibers.DEFAULT_PISTOL = "Pistol"
IgstrelCalibers.DEFAULT_RIFLE = "RifleA"

IgstrelCalibers.LIST = {
    Pistol = {
        id = "Pistol",
        nameKey = "IGUI_Igstrel_Caliber_Pistol",
        piercingN = 1,
        magazineType = "NizshiyIgstrel.IgstrelMagPistol",
    },
    RifleA = {
        id = "RifleA",
        nameKey = "IGUI_Igstrel_Caliber_RifleA",
        piercingN = 2,
        magazineType = "NizshiyIgstrel.IgstrelMagRifleA",
    },
}

return IgstrelCalibers
