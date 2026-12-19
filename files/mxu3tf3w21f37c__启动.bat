@echo off
setlocal
for %%f in ("%~dp0*.html") do (
  start "" "%%~ff"
)
