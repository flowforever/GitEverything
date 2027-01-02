use framework "AppKit"
use scripting additions

-- This is real OS input, not a direct menu callback. Exact PID, bundle
-- identity, executable, regular activation policy and host title must be
-- observed before one Cmd+Option+J. No accessibility settings are altered.
on run argv
    if (count argv) is not 4 and (count argv) is not 5 then error "Expected exact fixture PID, bundle identifier, executable path and stat identity, optional peer/preflight mode"
    set peerMode to false
    set preflightMode to false
    if (count argv) is 5 then
        if item 5 of argv is "peer" then
            set peerMode to true
        else if item 5 of argv is "preflight" then
            set preflightMode to true
        else
            error "Unknown native input mode"
        end if
    end if
    set fixturePID to (item 1 of argv) as integer
    set fixtureBundle to item 2 of argv
    set fixtureExecutable to (item 3 of argv) as text
    set fixtureIdentity to (item 4 of argv) as text
    set fixtureApplication to missing value
    repeat 8 times
        set fixtureApplication to current application's NSRunningApplication's runningApplicationWithProcessIdentifier:fixturePID
        if fixtureApplication is not missing value then exit repeat
        delay 0.05
    end repeat
    if fixtureApplication is missing value then error "Exact fixture PID is absent from NSRunningApplication (no Aqua application registration)"
    if (fixtureApplication's bundleIdentifier() as text) is not fixtureBundle then error "Wrong native fixture bundle identifier"
    if (fixtureApplication's activationPolicy() as integer) is not 0 then error "Fixture is not a regular foreground application"
    set executableURL to fixtureApplication's executableURL()
    if executableURL is missing value then error "Native fixture executable URL unavailable"
    set resolvedURL to executableURL's URLByResolvingSymlinksInPath()
    set actualPath to (resolvedURL's |path|()) as text
    set expectedURL to current application's NSURL's fileURLWithPath:fixtureExecutable
    set expectedResolvedURL to expectedURL's URLByResolvingSymlinksInPath()
    set expectedPath to (expectedResolvedURL's |path|()) as text
    -- Accept only the same actual file (device+inode). Canonical URL path
    -- spelling can differ on macOS, e.g. /var versus /private/var. A different
    -- binary with the same basename, bundle ID or byte hash is not accepted.
    log ("GE464_MAC_EXECUTABLE_PATHS actual_path=" & actualPath & " expected_path=" & expectedPath & " supplied_path=" & fixtureExecutable)
    set actualIdentity to do shell script "/usr/bin/stat -L -f '%d:%i' " & quoted form of actualPath
    set expectedIdentity to do shell script "/usr/bin/stat -L -f '%d:%i' " & quoted form of expectedPath
    if actualIdentity is not fixtureIdentity or expectedIdentity is not fixtureIdentity then error "Wrong native fixture executable identity; actual_path=" & actualPath & " expected_path=" & expectedPath & " supplied_path=" & fixtureExecutable & " actual_stat=" & actualIdentity & " expected_stat=" & expectedIdentity & " supplied_stat=" & fixtureIdentity
    log ("GE464_MAC_EXECUTABLE actual_path=" & actualPath & " expected_path=" & expectedPath & " supplied_path=" & fixtureExecutable & " matched_device_inode=" & fixtureIdentity)

    set processAttempts to 8
    if preflightMode then
        -- Public regular-app activation, before actual fault. This is not a
        -- TCC permission change and never substitutes for System Events
        -- exact PID/window verification or actual native input during fault.
        set activated to fixtureApplication's activateWithOptions:0
        log ("GE464_MAC_PREFLIGHT requested_activation=" & (activated as boolean))
        set processAttempts to 60
    end if
    tell application "System Events"
        set matchingProcesses to {}
        repeat processAttempts times
            set matchingProcesses to every application process whose unix id is fixturePID
            if (count matchingProcesses) is 1 then exit repeat
            delay 0.05
        end repeat
        if (count matchingProcesses) is not 1 then error "Exact fixture PID is absent or ambiguous in System Events"
        set targetProcess to item 1 of matchingProcesses
        if (unix id of targetProcess) is not fixturePID then error "Wrong native fixture process"
        set matchingWindows to every window of targetProcess whose name is "GE464 Native Host Fixture"
        if (count matchingWindows) is not 1 then error "Exact native host window absent or ambiguous"
        if not peerMode then
            set frontmost of targetProcess to true
            set targetWindow to item 1 of matchingWindows
            perform action "AXRaise" of targetWindow
        end if
        set hostIsFront to false
        repeat 8 times
            if frontmost of targetProcess is true then
                if name of front window of targetProcess is "GE464 Native Host Fixture" then
                    set hostIsFront to true
                    exit repeat
                end if
            end if
            delay 0.05
        end repeat
        if not hostIsFront then error "Exact native fixture host did not become foreground"
        set frontProcesses to every application process whose frontmost is true
        if (count frontProcesses) is not 1 then error "Foreground process ambiguous"
        if (unix id of (item 1 of frontProcesses)) is not fixturePID then error "Wrong foreground process"
        if name of front window of targetProcess is not "GE464 Native Host Fixture" then error "Wrong foreground host window"
        if preflightMode then
            -- Deliberately no keystroke in readiness mode.
            log "GE464_MAC_PREFLIGHT verified exact native host, no input sent"
        else if peerMode then
            keystroke "z"
        else
            keystroke "j" using {command down, option down}
        end if
    end tell
    if preflightMode then return "GE464_MAC_PREFLIGHT exact_PID=" & fixturePID & " exact_host_title=verified"
    if peerMode then return "GE464_EMBEDDED_PEER_OS_KEY exact_PID=" & fixturePID & " key=z"
    return "GE464_MAC_NATIVE_KEY exact_PID=" & fixturePID & " regular_bundle=" & fixtureBundle & " executable_stat=" & fixtureIdentity & " exact_host_title=verified"
end run
