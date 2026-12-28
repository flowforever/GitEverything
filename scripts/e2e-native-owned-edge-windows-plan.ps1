# Pure parser shared by the exact Windows PowerShell 5.1 native helper and preflight.
# Wrap the array in a JSON object so ConvertFrom-Json cannot emit a nested
# non-enumerated top-level array into PowerShell's array subexpression.
function Read-OwnedEdgePlan([string]$json) {
    if ($json.Length -lt 2 -or $json.Length -gt 8192) { throw 'Invalid bounded plan' }
    $decoded = ConvertFrom-Json -InputObject ('{"plan":' + $json + '}') -ErrorAction Stop
    if (@($decoded.PSObject.Properties.Name).Count -ne 1 -or $decoded.PSObject.Properties.Name -cne 'plan' -or $decoded.plan -isnot [Array]) { throw 'Invalid exact wheel array' }
    $plan = $decoded.plan
    if ($plan.Count -lt 1 -or $plan.Count -gt 40) { throw 'Invalid bounded plan' }
    $total = 0
    foreach ($pulse in $plan) {
        $keys = @($pulse.PSObject.Properties.Name)
        if ($keys.Count -ne 2 -or -not ($keys -ccontains 'sign') -or -not ($keys -ccontains 'pause') -or
            ($pulse.sign -isnot [int] -and $pulse.sign -isnot [long]) -or
            ($pulse.pause -isnot [int] -and $pulse.pause -isnot [long]) -or
            $pulse.sign -notin @(-1,1) -or $pulse.pause -lt 20 -or $pulse.pause -gt 100) { throw 'Invalid wheel pulse' }
        $total += [int]$pulse.pause
    }
    if ($total -gt 4000) { throw 'Invalid bounded duration' }
    return ,$plan
}
