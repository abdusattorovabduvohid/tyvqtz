# Отправка отчёта склада из 1С на сайт.
#
# Запускается Планировщиком заданий на заводском сервере каждый день в 08:57,
# после того как 1С сохранит файл (08:55). Ничего ставить не нужно: хватает
# PowerShell 5.1, который есть в любом Windows Server.
#
# Ставит его ornatish.cmd: спрашивает папку 1С и создаёт задание.
# Ручной запуск для проверки:
#   powershell -ExecutionPolicy Bypass -File C:\hisobot\yuborish.ps1 -Path D:\hisobot
# Результат каждого запуска пишется в log.txt рядом со скриптом.

param(
    # Где 1С сохраняет отчёт: папка или конкретный файл.
    # Если это папка — берём самый свежий .xlsx в ней: имя у отчёта меняется
    # («Проверка запасов 321.xlsx», «… 322.xlsx»).
    [string]$Path    = "D:\hisobot",
    [string]$Url     = "https://tyvqtz.uz/api/hisobot/upload",
    [string]$KeyFile = "$PSScriptRoot\kalit.txt",
    [string]$Log     = "$PSScriptRoot\log.txt"
)

function Write-Log($text) {
    Add-Content -Path $Log -Encoding UTF8 -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $text"
}

# Старый Windows Server по умолчанию не включает TLS 1.2, а Vercel принимает
# только его — без этой строки будет «Could not create SSL/TLS secure channel».
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

if (-not (Test-Path $KeyFile)) { Write-Log "XATO: kalit fayli yo'q: $KeyFile"; exit 1 }
$key = (Get-Content $KeyFile -Raw).Trim()

# 1С может ещё дописывать файл — пробуем до 5 раз с паузой в минуту.
for ($i = 1; $i -le 5; $i++) {
    try {
        $f = Get-Item $Path -ErrorAction Stop
        if ($f.PSIsContainer) {
            # «~$…» — временный файл, который Excel создаёт, пока отчёт открыт.
            $f = Get-ChildItem -Path $Path -Filter *.xlsx -File |
                Where-Object { -not $_.Name.StartsWith('~$') } |
                Sort-Object LastWriteTime -Descending |
                Select-Object -First 1
            if (-not $f) { Write-Log "XATO: papkada .xlsx fayl yo'q: $Path"; exit 1 }
        }

        # Вчерашний файл не шлём: пусть сайт честно покажет, что сегодняшнего нет.
        if ($f.LastWriteTime.Date -ne (Get-Date).Date) {
            Write-Log "XATO: fayl bugun yangilanmagan (oxirgi marta: $($f.LastWriteTime.ToString('dd.MM.yyyy HH:mm'))). 1C faylni saqlaganini tekshiring."
            exit 1
        }
        if ($f.LastWriteTime -gt (Get-Date).AddMinutes(-1)) { throw "1C hali yozyapti" }

        $headers = @{
            Authorization     = "Bearer $key"
            # Заголовки HTTP не переносят кириллицу — имя кодируем.
            "X-File-Name"     = [uri]::EscapeDataString($f.Name)
            "X-File-Modified" = $f.LastWriteTime.ToUniversalTime().ToString("o")
        }
        $res = Invoke-RestMethod -Uri $Url -Method Post -InFile $f.FullName `
            -ContentType "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" `
            -Headers $headers -TimeoutSec 60
        Write-Log "OK: $($f.Name) yuborildi, $($res.rows) ta qator ($([math]::Round($f.Length / 1KB)) KB)"
        exit 0
    } catch {
        $msg = $_.Exception.Message
        $code = 0
        $resp = $_.Exception.Response
        if ($resp) {
            $code = [int]$resp.StatusCode
            # Понятную причину сайт кладёт в тело ответа ({"error": "..."}).
            # PowerShell 5.1 его сам не показывает — дочитываем поток вручную.
            try {
                $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
                $reader.BaseStream.Position = 0
                $reader.DiscardBufferedData()
                $body = $reader.ReadToEnd()
                $err = ($body | ConvertFrom-Json).error
                if ($err) { $msg = $err }
            } catch { }
        }

        # 4xx — неверный ключ, не тот файл: повтор через минуту не поможет.
        if ($code -ge 400 -and $code -lt 500) { Write-Log "XATO ($code): $msg"; exit 1 }

        Write-Log "Urinish ${i}: $msg"
        if ($i -lt 5) { Start-Sleep -Seconds 60 }
    }
}
Write-Log "XATO: 5 urinishdan keyin ham yuborilmadi"
exit 1
