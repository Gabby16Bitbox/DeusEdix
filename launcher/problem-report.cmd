@echo off
rem DeusEdix does not start, or closes at once: this starts it, waits until it is closed and writes down what happened.
rem Plain Windows commands only, so that it works also when an antivirus stops DeusEdix.exe. Nothing is sent anywhere.
setlocal
title DeusEdix problem report
set "APP=%~dp0"
set "OUT=%LOCALAPPDATA%\DeusEdix\problem reports"
echo.
echo   DeusEdix starts now. Use it until the problem happens, or close it.
echo   Then a text file with what happened opens: read it, and send it if you want to.
echo.
start "" /wait "%APP%DeusEdix.exe" 2>"%TEMP%\DeusEdix-start.txt"
set "CODE=%ERRORLEVEL%"
echo   DeusEdix ended (code %CODE%). Writing the report...
rem (Windows writes a crash down a few seconds later)
"%SystemRoot%\System32\ping.exe" -n 4 127.0.0.1 >nul
"%APP%deusedix-cli.exe" --problem-report --exit-code %CODE% >nul 2>nul
if not errorlevel 1 goto show

rem the helper was stopped too: what Windows recorded, as it is
if not exist "%OUT%" mkdir "%OUT%"
set "FILE=%OUT%\DeusEdix start problem.txt"
set "SYS=%SystemRoot%\System32"
> "%FILE%" echo DEUSEDIX DID NOT START (exit code %CODE%). Made by problem-report.cmd on %DATE% %TIME%.
>>"%FILE%" echo Not even its helper program could run: most likely an antivirus or Windows stopped both.
>>"%FILE%" echo Read this file before you share it: the name of your Windows user may be in it.
>>"%FILE%" type "%TEMP%\DeusEdix-start.txt"
>>"%FILE%" ver
>>"%FILE%" echo --- the program
>>"%FILE%" dir "%APP%*.exe" 2>&1
>>"%FILE%" echo --- what Windows recorded in the last day
>>"%FILE%" "%SYS%\wevtutil.exe" qe Application "/q:*[System[TimeCreated[timediff(@SystemTime) <= 86400000]] and EventData[Data='DeusEdix.exe']]" /f:text /rd:true /c:10
"%SYS%\wevtutil.exe" qe "Microsoft-Windows-Windows Defender/Operational" "/q:*[System[(EventID=1116 or EventID=1117 or EventID=1121) and TimeCreated[timediff(@SystemTime) <= 86400000]]]" /f:xml /rd:true /c:20 | "%SYS%\findstr.exe" /i deusedix >>"%FILE%"
"%SYS%\wevtutil.exe" qe "Microsoft-Windows-CodeIntegrity/Operational" "/q:*[System[(EventID=3033 or EventID=3077) and TimeCreated[timediff(@SystemTime) <= 86400000]]]" /f:xml /rd:true /c:20 | "%SYS%\findstr.exe" /i deusedix >>"%FILE%"
>>"%FILE%" echo --- launcher.log
>>"%FILE%" type "%APP%logs\launcher.log" 2>&1
start "" notepad.exe "%FILE%"
exit /b

:show
for /f "delims=" %%F in ('dir /b /o-n "%OUT%\DeusEdix problem *.txt"') do (
  start "" notepad.exe "%OUT%\%%F"
  exit /b
)
