#requires -Version 7.5
# Offline design checks for IPC 0.3.0. No wallet runtime, fixture files or network required.
$ErrorActionPreference = 'Stop'
$schemaPath = Join-Path $PSScriptRoot 'ipc-schema.json'
$inventory = Get-Content -Raw (Join-Path $PSScriptRoot '../backend-functions.md')
$schema = Get-Content -Raw $schemaPath | ConvertFrom-Json -AsHashtable -Depth 100
$defs = $schema.definitions
$version = $defs.Version.const
if ($version -cne '0.3.0') { throw "Expected IPC 0.3.0, got $version" }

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
    if ($rows.Count -ne 38 -or $names.Count -ne 38 -or
        ($names | Sort-Object -Unique).Count -ne 38) { throw 'Command count drift' }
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
        if ($index[$kind].Count -ne 38) { throw "Incomplete $kind" }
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
    if ($writes -ne 18) { throw "Expected 20 reads and 18 writes, got $(38 - $writes) reads and $writes writes" }
}

Test-FunctionInventory $inventory
# Ensure the comparison rejects missing key flags, renamed/optionality drift, result drift and version drift.
foreach ($mutation in @(
    $inventory.Replace('W `lock_wallet(', '`lock_wallet(')
    $inventory.Replace('W `select_public_account(', '`select_public_account(')
    $inventory.Replace('W `prepare_shield(', '`prepare_shield(')
    $inventory.Replace('`list_pending_requests(', 'W `list_pending_requests(')
    $inventory.Replace('create_wallet(setup)', 'create_wallet(name)')
    $inventory.Replace('get_public_balances(scope, accountId, spender?)', 'get_public_balances(scope, accountId, spender)')
    $inventory.Replace('page/found/unresolved/notAccepted', 'page')
    $inventory.Replace('IPC `0.3.0`', 'IPC `0.2.0`')
)) {
    $rejected = $false
    try { Test-FunctionInventory $mutation } catch { $rejected = $true }
    if (!$rejected) { throw 'Inventory mutation escaped detection' }
}
'Inventory passed for 38 signatures, 20 reads, 18 writes and 8 drift mutations.'

function Assert-WireMessage([string]$label, [bool]$valid, $message) {
    $json = ConvertTo-Json -Depth 30 -Compress -InputObject $message
    $accepted = Test-Json -Json $json -SchemaFile $schemaPath -ErrorAction SilentlyContinue
    if ($accepted -ne $valid) { throw "Unexpected schema verdict for $label" }
}

$gasAsset = @{chainId='1'; assetId='gas-eth'; symbol='ETH'; decimals='18'}
$spender = @{kind='public'; chainId='1'; value='sampleContract'}
$resource = @{resourceId='sampleProof'; version='v1'}
$reply = @{kind='success'; version=$version; command='get_network_status'; requestId='r1'}
$reply.result = @{
    chainId='1'; available=$true; deploymentId='deploy-v1'; protocolVersion='v3';
    gasAsset=$gasAsset; proofResources=@($resource); shieldSpender=$spender;
    methods=@('broadcaster','selfRelay'); feeAssets=@('usdc')
}
Assert-WireMessage 'available network 0.3.0' $true $reply
$reply.version = '0.2.0'
Assert-WireMessage 'superseded 0.2.0 version' $false $reply
$reply.version = '0.1.0'
Assert-WireMessage 'old 0.1.0 version' $false $reply
$reply.version = $version
$reply.result.Remove('shieldSpender')
$reply.result.proofResources = @()
Assert-WireMessage 'no common resources or spender' $true $reply
$reply.result = @{chainId='1'; available=$true; proofResources=@()}
Assert-WireMessage 'missing deployment and gasAsset' $false $reply
$reply.result = @{chainId='1'; available=$false}
Assert-WireMessage 'unreachable' $true $reply
$reply.result.shieldSpender = $spender
Assert-WireMessage 'stale spender on unreachable chain' $false $reply

# Public balances without spender (gas + balances, no allowance) vs illegal assumed allowance
$scope = @{walletId='w1'; chainId='1'}
$pubReply = @{
    kind='success'; version=$version; command='get_public_balances'; requestId='rPub';
    result=@{
        scope=$scope; accountId='acct1';
        gas=@{chainId='1'; assetId='gas-eth'; units='500'};
        tokens=@(@{balance=@{chainId='1'; assetId='usdc'; units='1000'}});
        revision='1'
    }
}
Assert-WireMessage 'public balances without spender' $true $pubReply
$pubReply.result.tokens[0].allowance = '0'
Assert-WireMessage 'assumed zero allowance without spender' $false $pubReply

# Universal and restricted private addresses
$walletReply = @{
    kind='success'; version=$version; command='get_wallet'; requestId='rWal';
    result=@{
        kind='unlocked'; walletId='w1'; walletType='full'; allowed=@('view','receive');
        addresses=@(
            @{kind='private'; applicability='universal'; value='0zk1univ'},
            @{kind='private'; applicability='restricted'; chainId='1'; value='0zk1rest'}
        );
        revision='1'
    }
}
Assert-WireMessage 'universal and restricted addresses' $true $walletReply
$walletReply.result.addresses = @(@{kind='private'; applicability='universal'; chainId='1'; value='0zk1bad'})
Assert-WireMessage 'universal address with chainId' $false $walletReply

# Scanned receipt without operationId and pre-ID pending request
$txReply = @{
    kind='success'; version=$version; command='get_transaction'; requestId='rTx';
    result=@{
        transactionId='tx1'; scope=$scope; role='receive'; source='scanned';
        value=@{chainId='1'; assetId='usdc'; units='250'}; state='confirmed'; revision='1'
    }
}
Assert-WireMessage 'scanned receipt without operationId' $true $txReply

$pendingReply = @{
    kind='success'; version=$version; command='list_pending_requests'; requestId='rPend';
    result=@{
        items=@(@{
            recoveryRef='rec1'; category='write'; command='create_operation'; state='unresolved';
            blockedScope=@{kind='network'; scope=$scope; reserved=@(@{chainId='1'; assetId='usdc'; units='10'})};
            nextAction='reconcile'; updatedAt='2026-12-13T00:00:00Z'; revision='1'
        })
    }
}
Assert-WireMessage 'pre-ID pending request with reserved hold' $true $pendingReply

# Tagged sample vs protected onboarding and secret-field rejection
$request = @{
    kind='request'; version=$version; requestId='r2'; idempotencyKey='k1';
    command='create_wallet';
    args=@{setup=@{kind='protected'; purpose='createWallet'; walletType='full'}}
}
Assert-WireMessage 'protected create_wallet' $true $request
$request.args.setup.mnemonic = 'secret words'
Assert-WireMessage 'secret mnemonic field' $false $request

'Wire checks passed for IPC 0.3.0 discovery, version rejection, optional spender, addresses, scanned receipts, pre-ID recovery and secret rejection.'
