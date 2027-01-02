# Lua-тесты загрузчика `IgstrelPacks`

`packs_loader_spec.lua` содержит регрессионные сценарии для `IgstrelPacks.apply()`:
пустой реестр, слияние мода, `contentCheck` после слияния, пропуск по
`protocolVersion`, атомарный пропуск пака при коллизии, сортировка паков,
АКБ и ёмкости, каталог, калибры/магазины/патроны, битые данные.

Сценарии идут на **том же Kahlua-форке, что и Project Zomboid** (классы из
`projectzomboid.jar`), но игра не запускается. Каждый сценарий получает свежее
Lua-окружение; базовые shared-модули подключаются в порядке зависимостей.

## Запуск

Из корня репозитория:

```powershell
pwsh -File tools/igstrel-pack/test/lua/run.ps1
```

Если игра установлена не в стандартной папке Steam:

```powershell
pwsh -File tools/igstrel-pack/test/lua/run.ps1 -PzDir "D:\Games\ProjectZomboid"
```

Нужны `javac` (JDK 17+) и папка Project Zomboid. `run.ps1` компилирует
`PzLuaRunner.java` во временную `.tmp-lua-test\classes`, вытаскивает имена
сценариев из `packs_loader_spec.lua` и запускает их через `jre64\bin\java.exe`
игры. Рабочая папка на время запуска — папка игры: Kahlua читает из неё
`stdlib.lua`.

Ручной запуск (эквивалент того, что делает скрипт):

```powershell
javac -d .tmp-lua-test\classes tools\igstrel-pack\test\lua\PzLuaRunner.java
Set-Location "C:\Program Files (x86)\Steam\steamapps\common\ProjectZomboid"
jre64\bin\java.exe -cp "C:\...\NizshiyIgstrel\.tmp-lua-test\classes" PzLuaRunner `
    projectzomboid.jar "C:\...\NizshiyIgstrel\Contents\mods\NizshiyIgstrel\42.23\media\lua" `
    "C:\...\NizshiyIgstrel\tools\igstrel-pack\test\lua\packs_loader_spec.lua" no_packs apply_mod
```

Ожидаемый результат — строки `PASS <имя>` и итог `CASES=<N> FAILURES=0`.

## Паритет калькулятора конструктора (WB-2)

`calc_parity_spec.lua` прогоняет контрольные сборки через настоящие
`IgstrelStats`, `IgstrelEnergy`, `IgstrelMagazines`, `IgstrelAmmo`,
`IgstrelImpact` и печатает строки `RESULT <кейс> <ключ>=<значение>`. Этот же
набор сборок в тесте `test/weapon-builder-calc-parity.test.js` считается
`calc.js`; тест сам вызывает `run.ps1 -Spec calc_parity_spec.lua` и сравнивает
числа (и пропускается, если Project Zomboid или `javac` не найдены):

```powershell
pwsh -File tools/igstrel-pack/test/lua/run.ps1 -Spec calc_parity_spec.lua
```
