$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$powerpoint=$null;$presentation=$null;$word=$null;$document=$null
try {
  $powerpoint=New-Object -ComObject PowerPoint.Application
  $presentation=$powerpoint.Presentations.Open((Join-Path $root 'The_Matrix_Sprint3_Bonus_Features.pptx'),-1,0,0)
  $presentation.SaveAs((Join-Path $root 'The_Matrix_Sprint3_Bonus_Features.pdf'),32)
  Write-Output ('Exported presentation PDF ('+$presentation.Slides.Count+' slides).')
  $presentation.Close();$presentation=$null
  $powerpoint.Quit();$powerpoint=$null
  $word=New-Object -ComObject Word.Application
  $word.Visible=$false;$word.DisplayAlerts=0
  foreach($name in @('Sprint3_Presenter_Script','Sprint3_Live_Demo_Guide')){
    $document=$word.Documents.Open((Join-Path $PSScriptRoot ('pdf-html/'+$name+'.html')),$false,$true,$false)
    $document.PageSetup.TopMargin=[single]51
    $document.PageSetup.BottomMargin=[single]51
    $document.PageSetup.LeftMargin=[single]54
    $document.PageSetup.RightMargin=[single]54
    $document.ExportAsFixedFormat((Join-Path $root ($name+'.pdf')),17)
    Write-Output ('Exported '+$name+'.pdf')
    $document.Close(0);$document=$null
  }
}finally{
  if($document){$document.Close(0)}
  if($word){$word.Quit()}
  if($presentation){$presentation.Close()}
  if($powerpoint){$powerpoint.Quit()}
  [GC]::Collect();[GC]::WaitForPendingFinalizers()
}
