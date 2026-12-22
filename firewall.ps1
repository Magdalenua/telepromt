# Abre el puerto del teleprompter en el Firewall de Windows solo mientras el servidor corre.
# Lo lanza server.py con permisos de administrador; espera a que el servidor termine y vuelve a cerrarlo.
#
# Usa una regla propia, 'Teleprompter (puerto N)', que se crea al empezar y se borra al terminar:
# TCP, solo ese puerto, solo desde la red local y solo en redes privadas.
#
# En Windows, una regla que bloquea gana a una que permite. Si hay reglas que bloquean este python.exe
# (las crea el aviso de Windows al pulsar Cancelar), se desactivan mientras el servidor corre y se
# reactivan al cerrar. Sus nombres se anotan en la descripcion de la regla propia, por si el script se
# corta a medias. Las demas reglas de Python no se tocan.
param(
    [Parameter(Mandatory)][int]$ServerPid,
    [Parameter(Mandatory)][string]$Python,
    [int]$Port = 8000
)
$ErrorActionPreference = 'Stop'
$log = Join-Path $env:TEMP 'teleprompter-firewall.log'
$prefix = 'Teleprompter (puerto '
$ruleName = "$prefix$Port)"
function Log($msg) { Add-Content -Path $log -Value "$(Get-Date -Format 's')  $msg" -Encoding utf8 }

function Get-OwnRules {
    @(Get-NetFirewallRule | Where-Object { $_.DisplayName -like "$prefix*" })
}

function Get-BlockingRules {
    @(Get-NetFirewallApplicationFilter |
        Where-Object { [Environment]::ExpandEnvironmentVariables($_.Program) -ieq $Python } |
        Get-NetFirewallRule |
        Where-Object { $_.Direction -eq 'Inbound' -and $_.Action -eq 'Block' -and $_.Enabled -eq 'True' })
}

function Get-PausedNames($rule) { @("$($rule.Description)" -split ';' | Where-Object { $_ }) }

function Close-Port {
    foreach ($own in @(Get-OwnRules | Where-Object { $_.DisplayName -eq $ruleName })) {
        $paused = @(Get-PausedNames $own)
        $other = Get-OwnRules | Where-Object { $_.DisplayName -ne $ruleName } | Select-Object -First 1
        $own | Remove-NetFirewallRule
        if (-not $paused) { continue }
        if ($other) {
            # Otro teleprompter sigue abierto: reactivarlas lo cortaria, asi que lo hara el al cerrar.
            $all = @(Get-PausedNames $other) + $paused | Select-Object -Unique
            $other | Set-NetFirewallRule -Description ($all -join ';')
        } else {
            foreach ($n in $paused) {
                Get-NetFirewallRule -Name $n -ErrorAction SilentlyContinue | Set-NetFirewallRule -Enabled True
            }
        }
    }
}

function Open-Port {
    # Regla de versiones anteriores, que dejaba bloqueado todo Python al cerrar.
    Get-NetFirewallRule | Where-Object { $_.DisplayName -eq 'Teleprompter (Python)' } | Remove-NetFirewallRule
    Close-Port  # restos de una vez anterior que se corto a medias
    $blocking = Get-BlockingRules
    # Primero se anotan y despues se desactivan: si algo falla, Close-Port sabe que reactivar.
    $note = @{}
    if ($blocking) { $note.Description = @($blocking | ForEach-Object { $_.Name }) -join ';' }
    New-NetFirewallRule -DisplayName $ruleName @note `
        -Direction Inbound -Program $Python -Protocol TCP -LocalPort $Port -RemoteAddress LocalSubnet `
        -Profile Private -Action Allow | Out-Null
    foreach ($r in $blocking) { $r | Set-NetFirewallRule -Enabled False }
    Log "Puerto $Port abierto para la red local (servidor PID $ServerPid)."
}

try {
    Open-Port
    try { Wait-Process -Id $ServerPid } catch { }  # ya termino o no existe
} catch {
    Log "Error: $($_.Exception.Message)"
} finally {
    try { Close-Port; Log "Puerto $Port cerrado." } catch { Log "Error al cerrar: $($_.Exception.Message)" }
}
