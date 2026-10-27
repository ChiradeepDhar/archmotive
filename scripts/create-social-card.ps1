# Rebuild the self-hosted social card with Windows' built-in drawing library.
Add-Type -AssemblyName System.Drawing
$bitmap = New-Object System.Drawing.Bitmap 1200,630
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$graphics.Clear([System.Drawing.ColorTranslator]::FromHtml('#faf6fc'))
$ink = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#29213d'))
$accent = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#6950bd'))
$muted = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#716580'))
$soft = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#ebe0ff'))
$brand = New-Object System.Drawing.Font 'Arial',25,([System.Drawing.FontStyle]::Bold)
$heading = New-Object System.Drawing.Font 'Arial',35,([System.Drawing.FontStyle]::Regular)
$serif = New-Object System.Drawing.Font 'Georgia',38,([System.Drawing.FontStyle]::Italic)
$small = New-Object System.Drawing.Font 'Arial',17,([System.Drawing.FontStyle]::Regular)
$graphics.FillRectangle($accent,60,58,10,31)
$graphics.DrawString('AfterMerge.', $brand, $ink, 85, 51)
$graphics.DrawString('Practise the engineering', $heading, $ink, 55, 168)
$graphics.DrawString('decisions your current job', $heading, $ink, 55, 225)
$graphics.DrawString('never lets you make.', $serif, $accent, 55, 282)
$graphics.DrawString('A working backend. Six connected incidents.', $small, $muted, 62, 394)
$graphics.DrawString('Run. Investigate. Fix. Replay.', $small, $muted, 62, 433)
$graphics.FillRectangle($soft,865,150,260,295)
for ($i = 0; $i -lt 4; $i++) { $graphics.FillRectangle($accent,890 + ($i % 2) * 110,181 + [Math]::Floor($i / 2) * 110,78,78) }
$graphics.DrawString('4 seats. One more request.', $small, $accent, 835, 472)
$graphics.DrawString('FREE PILOT  /  IN YOUR BROWSER', $small, $accent, 62, 551)
$destination = Join-Path $PSScriptRoot '..\public\social-card.png'
$bitmap.Save($destination, [System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose()
$bitmap.Dispose()
foreach ($resource in @($ink,$accent,$muted,$soft,$brand,$heading,$serif,$small)) { $resource.Dispose() }
