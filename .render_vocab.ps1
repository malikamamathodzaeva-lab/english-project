param([int]$StartUnit=1,[int]$EndUnit=78)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Drawing
$ErrorActionPreference='Stop'
function Wait-Operation($operation,[Type]$resultType){
  $method=[System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object{$_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'}|Select-Object -First 1
  $method.MakeGenericMethod($resultType).Invoke($null,@($operation)).GetAwaiter().GetResult()
}
function Wait-Action($action){
  $method=[System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object{$_.Name -eq 'AsTask' -and -not $_.IsGenericMethod -and $_.GetParameters().Count -eq 1}|Select-Object -First 1
  $task=$method.Invoke($null,@($action));$null=$task.GetAwaiter().GetResult()
}
$sourcePath='C:\Users\Admin\Downloads\470_6_English_for_Everyone_English_Vocabulary_Builder_2018_360p.pdf'
$file=Wait-Operation ([Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]::GetFileFromPathAsync($sourcePath)) ([Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime])
$pdf=Wait-Operation ([Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime])
$jpeg=[System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|Where-Object MimeType -eq 'image/jpeg'
$quality=[System.Drawing.Imaging.EncoderParameters]::new(1)
$quality.Param[0]=[System.Drawing.Imaging.EncoderParameter]::new([System.Drawing.Imaging.Encoder]::Quality,[long]90)
for($unit=$StartUnit;$unit -le $EndUnit;$unit++){
  $folder=Join-Path (Get-Location) ('assets\vocabulary\unit_{0:D2}' -f $unit)
  New-Item -ItemType Directory -Force -Path $folder|Out-Null
  $first=12+4*($unit-1)
  for($offset=0;$offset -lt 4;$offset++){
    $page=$pdf.GetPage([uint32]($first+$offset-1))
    $renderOptions=[Windows.Data.Pdf.PdfPageRenderOptions,Windows.Data.Pdf,ContentType=WindowsRuntime]::new()
    $renderOptions.DestinationWidth=[uint32][math]::Round($page.Size.Width*3)
    $renderOptions.DestinationHeight=[uint32][math]::Round($page.Size.Height*3)
    $stream=[Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]::new()
    Wait-Action $page.RenderToStreamAsync($stream,$renderOptions);$stream.Seek(0)
    $source=[System.IO.WindowsRuntimeStreamExtensions]::AsStream($stream)
    $image=[System.Drawing.Image]::FromStream($source)
    $target=Join-Path $folder ('teaching_{0}.jpg' -f ($offset+1))
    $image.Save($target,$jpeg,$quality)
    $image.Dispose();$source.Dispose();$stream.Dispose();$page.Dispose()
  }
  if(($unit%10)-eq 0){Write-Output "Rendered unit $unit / 78"}
}
