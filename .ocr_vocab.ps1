param([int]$StartUnit=1,[int]$EndUnit=78,[switch]$InspectOnly)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$ErrorActionPreference='Stop'

function Wait-Operation($operation,[Type]$resultType){
  $method=[System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object{$_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'}|Select-Object -First 1
  $method.MakeGenericMethod($resultType).Invoke($null,@($operation)).GetAwaiter().GetResult()
}

$engine=[Windows.Media.Ocr.OcrEngine,Windows.Media.Ocr,ContentType=WindowsRuntime]::TryCreateFromUserProfileLanguages()
if(-not $engine){throw 'Windows OCR engine is unavailable.'}
$storageFileType=[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$fileAccessType=[Windows.Storage.FileAccessMode,Windows.Storage,ContentType=WindowsRuntime]
$streamType=[Windows.Storage.Streams.IRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$decoderType=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$bitmapType=[Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$resultType=[Windows.Media.Ocr.OcrResult,Windows.Media.Ocr,ContentType=WindowsRuntime]
$results=[ordered]@{}
for($unit=$StartUnit;$unit -le $EndUnit;$unit++){
  $pages=@()
  for($page=1;$page -le 4;$page++){
    $path=Join-Path (Get-Location) ('assets\vocabulary\unit_{0:D2}\teaching_{1}.jpg' -f $unit,$page)
    $file=Wait-Operation ($storageFileType::GetFileFromPathAsync((Resolve-Path $path).Path)) $storageFileType
    $stream=Wait-Operation ($file.OpenAsync($fileAccessType::Read)) $streamType
    $decoder=Wait-Operation ($decoderType::CreateAsync($stream)) $decoderType
    $bitmap=Wait-Operation ($decoder.GetSoftwareBitmapAsync()) $bitmapType
    $ocr=Wait-Operation ($engine.RecognizeAsync($bitmap)) $resultType
    $lines=@($ocr.Lines|ForEach-Object{$_.Text})
    $pages+=($lines -join "`n")
    $bitmap.Dispose();$stream.Dispose()
  }
  $results[[string]$unit]=$pages
  if($InspectOnly){for($page=0;$page -lt $pages.Count;$page++){Write-Output "--- UNIT $unit PAGE $($page+1) ---";Write-Output $pages[$page]}}
  elseif(($unit%5)-eq 0){Write-Output "OCR unit $unit / $EndUnit"}
}
if(-not $InspectOnly){
  $json=ConvertTo-Json -InputObject $results -Depth 5 -Compress
  Set-Content -LiteralPath 'vocabulary-audio-data.js' -Value ('window.VOCABULARY_AUDIO_TEXT = '+$json+';') -Encoding utf8
}
