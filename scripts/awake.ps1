# Runs a command while asking Windows not to sleep; the normal state is restored when it ends (also on failure).
# Usage (repo root, PowerShell):  .\scripts\awake.ps1 -Command 'npm run check'
# The exit code of the command is passed on, so it can be chained:  .\scripts\awake.ps1 -Command 'npm run check'; if ($LASTEXITCODE -eq 0) { … }
# Flags are written as [uint32] decimals: a hex literal such as 0x80000000 is an Int32 (negative) in PowerShell
# and cannot be passed to the UInt32 parameter.
param([Parameter(Mandatory)][string]$Command)
if (-not ('Win32.Power' -as [type])) {
  Add-Type -Namespace Win32 -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
}
$ES_CONTINUOUS = [uint32]2147483648        # 0x80000000
$ES_AWAKE = [uint32]2147483713             # 0x80000041 = ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_AWAYMODE_REQUIRED
if ([Win32.Power]::SetThreadExecutionState($ES_AWAKE) -eq 0) { Write-Warning 'Could not keep Windows awake.' }
$code = 0
try {
  Invoke-Expression $Command
  $code = $LASTEXITCODE
} finally {
  if ([Win32.Power]::SetThreadExecutionState($ES_CONTINUOUS) -eq 0) { Write-Warning 'Could not restore the normal sleep state.' }
}
exit $code
