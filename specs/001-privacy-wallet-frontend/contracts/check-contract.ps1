#requires -Version 7.5
# Offline design checks. No wallet runtime, fixture files or network required.
$ErrorActionPreference = 'Stop'
$schemaPath = Join-Path $PSScriptRoot 'ipc-schema.json'
$inventory = Get-Content -Raw (Join-Path $PSScriptRoot '../backend-functions.md')
$schema = Get-Content -Raw $schemaPath | ConvertFrom-Json -AsHashtable -Depth 100
$defs = $schema.definitions
$version = $defs.Version.const

function Get-FieldList($shape) {
    $fields = foreach ($key in $shape.properties.psbase.Keys) {
        if ($key -cin $shape.required) { $key } else { $key + '?' }
    }
    return ($fields -join ', ')
}

function Get-ResultLabel($shape) {
    if ($shape.'$ref') { return $shape.'$ref'.Split('/')[-1] }
    if ($shape.oneOf) {
        $tags = foreach ($branch in $shape.oneOf) {
            if ($branch.'$ref') {
                $union = $defs[$branch.'$ref'.Split('/')[-1]]
                foreach ($variant in $union.oneOf) { $variant.properties.kind.const }
            } else { $branch.properties.kind.const }
        }
        return ($tags -join '/')
    }
    if ($shape.properties.items) {
        return 'Page<' + (Get-ResultLabel $shape.properties.items.items) + '>'
    }
    return Get-FieldList $shape
}

function Test-FunctionInventory([string]$document) {
    if (!$document.Contains('IPC `' + $version + '`')) { throw 'Inventory version drift' }
    $rows = [regex]::Matches($document, '(?m)^\| (W )?`(\w+)\(([^)]*)\)` \| `([^`]+)`')
    $names = $defs.Command.enum
    if ($rows.Count -ne 35 -or $names.Count -ne 35 -or
        ($names | Sort-Object -Unique).Count -ne 35) { throw 'Command count drift' }
    $index = @{}
    foreach ($kind in 'Request','Success') {
        $index[$kind] = @{}
        foreach ($ref in $defs[$kind].oneOf) {
            $shape = $defs[$ref.'$ref'.Split('/')[-1]]
            $name = $shape.properties.command.const
            if ($name -cnotin $names -or $index[$kind].ContainsKey($name)) {
                throw "Unexpected or duplicate $kind command $name"
            }
            $index[$kind][$name] = $shape
        }
        if ($index[$kind].Count -ne 35) { throw "Incomplete $kind" }
    }
    $writes = 0
    foreach ($name in $names) {
        $row = @($rows | Where-Object { $_.Groups[2].Value -ceq $name })
        if ($row.Count -ne 1) { throw "Missing or duplicate inventory entry for $name" }
        $request = $index.Request[$name]
        $write = 'idempotencyKey' -cin $request.required
        if ($write) { $writes++ }
        if ($write -ne $row[0].Groups[1].Success -or
            $write -ne $request.properties.Contains('idempotencyKey') -or
            (Get-FieldList $request.properties.args) -cne $row[0].Groups[3].Value -or
            (Get-ResultLabel $index.Success[$name].properties.result) -cne $row[0].Groups[4].Value) {
            throw "Signature drift for $name"
        }
    }
    if ($writes -ne 16) { throw 'Expected 19 reads and 16 writes' }
}

Test-FunctionInventory $inventory
# Ensure the comparison rejects a missing key flag, renamed argument and missing result branch.
foreach ($mutation in @(
    $inventory.Replace('W `lock_wallet(', '`lock_wallet(')
    $inventory.Replace('create_wallet(setup)', 'create_wallet(name)')
    $inventory.Replace('page/found/unresolved/notAccepted', 'page')
)) {
    $rejected = $false
    try { Test-FunctionInventory $mutation } catch { $rejected = $true }
    if (!$rejected) { throw 'Inventory mutation escaped detection' }
}
'Inventory passed for 35 signatures, 19 reads, 16 writes and 3 drift mutations.'

function Assert-WireMessage([string]$label, [bool]$valid, $message) {
    $json = ConvertTo-Json -Depth 30 -Compress -InputObject $message
    $accepted = Test-Json -Json $json -SchemaFile $schemaPath -ErrorAction SilentlyContinue
    if ($accepted -ne $valid) { throw "Unexpected schema verdict for $label" }
}

$reply = @{kind='success'; version=$version; command='get_network_status'; requestId='r1'}
$spender = @{kind='public'; chainId='1'; value='sampleContract'}
$resource = @{resourceId='sampleProof'; version='v1'}
$reply.result = @{chainId='1'; available=$true; proofResources=@($resource); shieldSpender=$spender}
Assert-WireMessage 'available' $true $reply
$reply.version = '0.1.0'
Assert-WireMessage 'old version' $false $reply
$reply.version = $version
$reply.result = @{chainId='1'; available=$true; proofResources=@()}
Assert-WireMessage 'no common resources or spender' $true $reply
$reply.result = @{chainId='1'; available=$true}
Assert-WireMessage 'missing requirements' $false $reply
$reply.result.proofResources = @(@{resourceId='sampleProof'})
Assert-WireMessage 'missing version' $false $reply
$reply.result.proofResources = @($resource,$resource)
Assert-WireMessage 'duplicate requirement' $false $reply
$reply.result.proofResources = @($resource)
$reply.result.shieldSpender = @{kind='private'; chainId='1'; value='samplePrivate'}
Assert-WireMessage 'private spender' $false $reply
$reply.result = @{chainId='1'; available=$false}
Assert-WireMessage 'unreachable' $true $reply
$reply.result.shieldSpender = $spender
Assert-WireMessage 'stale spender on unreachable chain' $false $reply
$reply.command = 'list_operations'
$reply.result = @{kind='page'; page=@{items=@()}}
Assert-WireMessage 'activity page' $true $reply
foreach ($tag in 'unresolved','notAccepted','found') {
    $reply.result = @{kind=$tag}
    Assert-WireMessage "lookup without operation $tag" ($tag -ne 'found') $reply
}
$request = @{kind='request'; version=$version; requestId='r2'; command='lock_wallet'; args=@{walletId='sampleA'}}
Assert-WireMessage 'missing write key' $false $request
$request.idempotencyKey = 'sampleKey'
Assert-WireMessage 'keyed lock' $true $request
$request.command = 'create_wallet'
$request.args = @{setup=@{sampleId='sampleA'; walletType='full'}}
Assert-WireMessage 'sample onboarding' $true $request
$request.args.setup.name = 'unexpected'
Assert-WireMessage 'undeclared wallet name' $false $request
'Wire checks passed for network discovery, version, recovery, lock and sample creation.'
