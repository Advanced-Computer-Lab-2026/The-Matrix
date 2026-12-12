$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$assets = Join-Path $root 'assets'
$previews = Join-Path $root 'previews'
[void](New-Item -ItemType Directory -Path $previews -Force)
$content = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'slide_content.json') -Raw -Encoding UTF8 | ConvertFrom-Json
Add-Type -AssemblyName System.Drawing
function C([string]$hex) {
  $hex = $hex.TrimStart('#')
  return [Convert]::ToInt32($hex.Substring(0,2),16) + 256*[Convert]::ToInt32($hex.Substring(2,2),16) + 65536*[Convert]::ToInt32($hex.Substring(4,2),16)
}
$navy=C '152641'; $navy2=C '233750'; $white=C 'FFFFFF'; $blue=C 'E8EDF5'; $pale=C 'F5F8FC'; $gold=C 'BD9552'; $sand=C 'F3E8D2'; $ink=C '26343E'; $muted=C '53616A'; $teal=C '24766F'; $border=C 'DFDED6'
function Box($s,$x,$y,$w,$h,$fill,$stroke=$null,[int]$kind=1) {
  $q=$s.Shapes.AddShape($kind,[single]$x,[single]$y,[single]$w,[single]$h)
  if($null -eq $fill){$q.Fill.Visible=0}else{$q.Fill.Solid();$q.Fill.ForeColor.RGB=$fill}
  if($null -eq $stroke){$q.Line.Visible=0}else{$q.Line.ForeColor.RGB=[int]$stroke;$q.Line.Weight=[single]0.8}
  if($kind -eq 5){$q.Adjustments.Item(1)=[single]([Math]::Min(0.2,8/[Math]::Min($w,$h)))}
  return $q
}
function Txt($s,$str,$x,$y,$w,$h,$size=18,$color=$ink,[switch]$Bold,[switch]$Center) {
  $q=$s.Shapes.AddTextbox(1,[single]$x,[single]$y,[single]$w,[single]$h)
  $q.Name='Text: '+($str -replace "`n",' ')
  $f=$q.TextFrame2; $f.MarginLeft=0;$f.MarginRight=0;$f.MarginTop=0;$f.MarginBottom=0;$f.WordWrap=-1;$f.AutoSize=0
  $f.TextRange.Text=[string]$str; $f.TextRange.Font.Name='Segoe UI';$f.TextRange.Font.Size=[single]$size;$f.TextRange.Font.Fill.ForeColor.RGB=[int]$color
  if($Bold){$f.TextRange.Font.Name='Segoe UI Semibold';$f.TextRange.Font.Bold=-1}
  $f.TextRange.ParagraphFormat.SpaceAfter=0;$f.TextRange.ParagraphFormat.SpaceBefore=0
  if($Center){$f.TextRange.ParagraphFormat.Alignment=2}
  $q.TextFrame.AutoSize=0;$f.AutoSize=0
  $q.Width=[single]$w;$q.Height=[single]$h
  return $q
}
function Ln($s,$x1,$y1,$x2,$y2,$color=$gold,$weight=1.5) {
  $q=$s.Shapes.AddLine([single]$x1,[single]$y1,[single]$x2,[single]$y2);$q.Line.ForeColor.RGB=[int]$color;$q.Line.Weight=[single]$weight;return $q
}
function Pic($s,$name,$x,$y,$w,$h,$region=$null) {
  $file=Join-Path $assets $name
  $img=[System.Drawing.Image]::FromFile($file);$iw=$img.Width;$ih=$img.Height;$img.Dispose()
  if($null -eq $region){$region=@(0,0,$iw,$ih)}
  $scale=[Math]::Max($w/$region[2],$h/$region[3])
  $q=$s.Shapes.AddPicture($file,0,-1,[single]$x,[single]$y,-1,-1)
  $q.Name='Screenshot or source photo: '+$name
  $crop=$q.PictureFormat.Crop
  $crop.ShapeWidth=[single]$w;$crop.ShapeHeight=[single]$h
  $crop.PictureWidth=[single]($iw*$scale);$crop.PictureHeight=[single]($ih*$scale)
  $crop.PictureOffsetX=[single](($iw/2-$region[0]-$region[2]/2)*$scale)
  $crop.PictureOffsetY=[single](($ih/2-$region[1]-$region[3]/2)*$scale)
  $q.Left=[single]$x;$q.Top=[single]$y
  return $q
}
function Icon($s,$kind,$x,$y,$size,$color=$navy) {
  $u=$size/32
  if($kind -eq 'calendar'){
    $null=Box $s ($x+3*$u) ($y+6*$u) (26*$u) (23*$u) $null $color 5
    $null=Ln $s ($x+3*$u) ($y+13*$u) ($x+29*$u) ($y+13*$u) $color 1.6
    foreach($i in @(10,22)){$null=Ln $s ($x+$i*$u) ($y+2*$u) ($x+$i*$u) ($y+9*$u) $color 1.8}
    foreach($i in @(10,17,24)){$null=Box $s ($x+$i*$u) ($y+19*$u) (2*$u) (2*$u) $color}
  }elseif($kind -eq 'support'){
    $null=Box $s ($x+1*$u) ($y+2*$u) (30*$u) (28*$u) $null $color 5
    $null=Ln $s ($x+6*$u) ($y+24*$u) ($x+13*$u) ($y+17*$u) $color 2
    $null=Ln $s ($x+13*$u) ($y+17*$u) ($x+18*$u) ($y+20*$u) $color 2
    $null=Ln $s ($x+18*$u) ($y+20*$u) ($x+26*$u) ($y+10*$u) $color 2
    $null=Ln $s ($x+20*$u) ($y+10*$u) ($x+26*$u) ($y+10*$u) $color 2
    $null=Ln $s ($x+26*$u) ($y+10*$u) ($x+26*$u) ($y+16*$u) $color 2
  }elseif($kind -eq 'jobs'){
    $null=Box $s ($x+10*$u) ($y+3*$u) (12*$u) (7*$u) $null $color 5
    $null=Box $s ($x+2*$u) ($y+10*$u) (28*$u) (19*$u) $null $color 5
    $null=Ln $s ($x+2*$u) ($y+18*$u) ($x+30*$u) ($y+18*$u) $color 1.6
    $null=Ln $s ($x+14*$u) ($y+17*$u) ($x+18*$u) ($y+17*$u) $color 2.5
  }elseif($kind -eq 'events'){
    $null=Box $s ($x+2*$u) ($y+5*$u) (28*$u) (25*$u) $null $color 5
    $null=Ln $s ($x+2*$u) ($y+12*$u) ($x+30*$u) ($y+12*$u) $color 1.5
    $null=Box $s ($x+11*$u) ($y+17*$u) (10*$u) (9*$u) $null $color 9
    $null=Ln $s ($x+16*$u) ($y+18*$u) ($x+16*$u) ($y+22*$u) $color 1.5
    $null=Ln $s ($x+16*$u) ($y+22*$u) ($x+20*$u) ($y+22*$u) $color 1.5
  }else{
    $null=Box $s ($x+2*$u) ($y+5*$u) (14*$u) (23*$u) $null $color 5
    $null=Box $s ($x+16*$u) ($y+5*$u) (14*$u) (23*$u) $null $color 5
    $null=Ln $s ($x+6*$u) ($y+12*$u) ($x+12*$u) ($y+12*$u) $color 1.5
    $null=Ln $s ($x+20*$u) ($y+12*$u) ($x+26*$u) ($y+12*$u) $color 1.5
    $null=Ln $s ($x+6*$u) ($y+18*$u) ($x+12*$u) ($y+18*$u) $color 1.5
  }
}
function Footer($s,$num,[switch]$Dark){
  $fc=$muted;if($Dark){$fc=$blue}
  $null=Ln $s 48 512 912 512 $(if($Dark){$navy2}else{$border}) 0.6
  $null=Txt $s 'THE MATRIX  /  ADVANCED COMPUTER LAB' 48 520 630 14 8.5 $fc
  $null=Txt $s ('SPRINT 03   /   '+$num.ToString('00')+' - 09') 756 519 156 15 8.5 $fc -Center
}
function Header($s,$section,$title,$roles){
  $null=Txt $s $section 48 30 820 18 10 $teal -Bold
  $null=Txt $s $title 48 57 864 48 32 $navy -Bold
  $null=Box $s 48 111 120 3 $gold
  if($roles){$null=Txt $s $roles 48 125 850 19 10.5 $muted}
}
function Bullet($s,$title,$x,$y,$w=270){
  $null=Box $s $x ($y+6) 5 5 $gold $null 9
  $null=Txt $s $title ($x+16) $y ($w-16) 40 16 $ink
}
function FeatureLeft($s,$problem,$bullets,$impact){
  $null=Txt $s 'THE PROBLEM' 48 169 270 15 9.5 $teal -Bold
  $null=Txt $s $problem 48 190 270 66 20 $navy -Bold
  for($i=0;$i -lt $bullets.Count;$i++){Bullet $s $bullets[$i] 48 (273+$i*43)}
  $null=Box $s 48 416 270 63 $blue $null 5
  $null=Txt $s 'UNIVERSITY VALUE' 62 427 242 15 9 $teal -Bold
  $null=Txt $s $impact 62 445 242 27 14 $navy -Bold
}
function Frame($s,$label,$x=350,$y=158,$w=562,$h=330){
  $null=Box $s ($x-1) ($y-1) ($w+2) ($h+2) $white $border 5
  $null=Box $s $x $y $w 22 $navy
  $null=Txt $s $label ($x+12) ($y+5) ($w-24) 12 7.5 $white
}
$app=$null;$deck=$null
try {
  $app=New-Object -ComObject PowerPoint.Application
  $deck=$app.Presentations.Add(0)
  $deck.PageSetup.SlideWidth=960;$deck.PageSetup.SlideHeight=540
  # Some Office automation installations do not expose the document-property collection.
  try { $deck.BuiltInDocumentProperties.Item(1).Value='The Matrix: Sprint 3 Bonus Features' } catch {}
  for($i=1;$i -le 9;$i++){
    $s=$deck.Slides.Add($i,12);$s.FollowMasterBackground=0;$s.Background.Fill.ForeColor.RGB=$white
    if($i -eq 1){
      $s.Background.Fill.ForeColor.RGB=$navy
      $null=Pic $s 'campus.png' 552 0 408 540
      $shade=Box $s 552 0 408 540 $navy;$shade.Fill.Transparency=0.26
      $null=Box $s 532 0 20 540 $gold
      $null=Txt $s 'THE MATRIX' 48 42 450 24 12 $sand -Bold
      $null=Txt $s 'University Scheduling System' 48 74 455 24 14 $blue
      $null=Txt $s 'Sprint 3' 44 171 455 70 56 $white -Bold
      $null=Txt $s 'Bonus Features' 48 242 455 58 40 $white -Bold
      $null=Box $s 48 324 76 4 $gold
      $null=Txt $s 'Five workflows for a more`nconnected university'.Replace('`n',"`n") 48 350 440 68 23 $blue
      $null=Txt $s 'ADVANCED COMPUTER LAB  /  MERN STACK' 48 468 455 20 10 $sand -Bold
      $null=Box $s 600 378 300 94 $navy $null 5
      $null=Txt $s '05' 620 386 98 70 54 $sand -Bold
      $null=Txt $s 'FEATURES`nONE CONNECTED CAMPUS'.Replace('`n',"`n") 728 402 160 46 13 $white -Bold
      Footer $s $i -Dark
    }elseif($i -eq 2){
      Header $s 'SPRINT 3 / FEATURE MAP' 'Five features. One connected campus.' ''
      $labels=@('Advising`nAppointments','Back on`nTrack','Campus`nOpportunities','Campus`nEvents','Summer`nPetitions')
      $outcomes=@('Find a time.`nBook with confidence.','Turn concerns`ninto a study plan.','Apply, interview`nand follow decisions.','Discover activities`nand save favorites.','Express demand`nbefore offerings.')
      $roles=@('STUDENTS + ADVISORS','STUDENTS + STAFF','STUDENTS + RECRUITERS','STUDENTS + PUBLISHERS','STUDENTS + COORDINATORS')
      $icons=@('calendar','support','jobs','events','book')
      for($j=0;$j -lt 5;$j++){
        $x=48+$j*176
        $null=Box $s $x 164 160 286 $(if($j%2){$pale}else{$blue}) $null 5
        $null=Txt $s ('0'+($j+1)) ($x+16) 180 42 24 13 $teal -Bold
        Icon $s $icons[$j] ($x+17) 221 31 $navy
        $null=Txt $s $labels[$j].Replace('`n',"`n") ($x+16) 271 136 57 20 $navy -Bold
        $null=Txt $s $outcomes[$j].Replace('`n',"`n") ($x+16) 344 133 52 13.5 $muted
        $null=Txt $s $roles[$j] ($x+16) 417 133 28 7.5 $teal -Bold
      }
      $null=Txt $s 'Useful services around the core scheduling experience.' 48 475 864 24 17 $navy -Bold
      Footer $s $i
    }elseif($i -eq 3){
      Header $s '01 / ADVISOR ACCESS' 'Academic Advising Appointment Booking' 'Students  /  Advisors'
      FeatureLeft $s 'Finding advisor time should be straightforward.' @('Recurring office hours','Immediate, protected bookings','Cancellation with a reason') 'Less manual coordination.'
      Frame $s 'ACTUAL REACT UI  /  SYNTHETIC TEST DATA'
      $null=Pic $s 'appointments-advisor.png' 351 181 560 262 @(0,0,1440,850)
      $null=Box $s 670 340 245 139 $white $border 5
      $null=Pic $s 'appointments-confirmation.png' 676 346 233 127 @(0,0,739,480)
      $null=Box $s 350 454 298 34 $sand $null 5
      $null=Txt $s '08:20 END   >   08:21 COMPLETED' 363 464 272 15 11 $navy -Bold
      Footer $s $i
    }elseif($i -eq 4){
      Header $s '02 / ACADEMIC RECOVERY' 'Back on Track' 'Students  /  Advisors  /  Coordinators  /  Administrators'
      FeatureLeft $s "Academic concerns need`na practical next step." @('Rule-based academic monitoring','Private check-ins and study plans','Student-owned progress updates') 'Support with a clear path forward.'
      Frame $s 'ACTUAL REACT UI  /  MOCKED SYNTHETIC DATA'
      $null=Pic $s 'back-on-track-react.png' 351 181 560 208 @(0,0,1425,620)
      $null=Box $s 351 389 560 25 $blue
      $null=Txt $s 'FROM CHECK-IN TO ACTION' 364 396 530 13 9 $teal -Bold
      $null=Pic $s 'back-on-track-react.png' 351 414 560 73 @(0,1060,1100,240)
      Footer $s $i
    }elseif($i -eq 5){
      Header $s '03 / CAMPUS RECRUITMENT' 'Campus Opportunities' 'Students  /  Coordinators  /  Administrators'
      FeatureLeft $s 'Recruitment should have one visible workflow.' @('Backend academic eligibility checks','Applications and interview responses','Saved jobs and status history') 'Clearer recruitment decisions.'
      Frame $s 'ACTUAL REACT UI  /  ISOLATED TEST DATABASE'
      $null=Pic $s 'opportunities.png' 351 181 560 306 @(495,415,910,600)
      Footer $s $i
    }elseif($i -eq 6){
      Header $s '04 / CAMPUS DISCOVERY' 'Campus Events' 'Students  /  Advisors  /  Coordinators  /  Administrators'
      FeatureLeft $s 'Campus activities need a shared place to be found.' @('Drafts, audiences and publication','Posters and persistent favorites','Cancellation and external links') 'More visible campus participation.'
      Frame $s 'ACTUAL REACT UI  /  ISOLATED TEST DATABASE'
      $null=Pic $s 'events.png' 351 181 560 306 @(0,80,1425,1000)
      Footer $s $i
    }elseif($i -eq 7){
      Header $s '05 / DEMAND-LED PLANNING' 'Summer Course Petitions' 'Students  /  Coordinators  /  Administrators for official offering publication'
      FeatureLeft $s 'Plan summer offerings with informed student demand.' @('Eligible requests and confirmation','Confirmed-demand evidence','Decisions and offering-draft transfer') 'Better evidence before offerings.'
      Frame $s 'ACTUAL REACT UI  /  DEMONSTRATION POLICY'
      $null=Pic $s 'summer-demand-react.png' 351 181 560 269 @(20,240,1385,875)
      $null=Box $s 351 450 560 37 $sand
      $null=Txt $s 'REQUEST  >  CONFIRM  >  REVIEW  >  OFFERING DRAFT' 364 462 534 15 10.5 $navy -Bold
      Footer $s $i
    }elseif($i -eq 8){
      Header $s 'ENGINEERING / VERIFICATION' 'Built on MERN. Checked at every layer.' ''
      $tech=@(@('React','Role-specific frontend'),@('Express + Node.js','APIs, notifications, jobs'),@('MongoDB','Transactional persistence'))
      for($j=0;$j -lt 3;$j++){
        $x=48+$j*298;$null=Box $s $x 143 268 90 $blue $null 5
        $null=Txt $s $tech[$j][0] ($x+17) 158 234 26 22 $navy -Bold
        $null=Txt $s $tech[$j][1] ($x+17) 195 234 22 12 $muted
        if($j -lt 2){$null=Ln $s ($x+278) 181 ($x+285) 188 $gold 1.8;$null=Ln $s ($x+285) 188 ($x+278) 195 $gold 1.8}
      }
      $metrics=@(@('362','BACKEND TESTS PASSED'),@('107','FRONTEND TESTS PASSED'),@('88','SELECTED DB / API CHECKS PASSED'))
      for($j=0;$j -lt 3;$j++){
        $x=48+$j*298;$null=Txt $s $metrics[$j][0] $x 266 268 78 64 $navy -Bold
        $null=Box $s $x 351 55 3 $gold
        $null=Txt $s $metrics[$j][1] $x 367 268 35 11.5 $teal -Bold
      }
      $null=Txt $s 'Frontend production build passed  /  Syntax and whitespace checks passed' 48 397 864 15 10 $muted
      $null=Box $s 48 417 864 61 $sand $null 5
      $null=Txt $s '14 opt-in backend suites skipped in the default run.' 63 428 830 21 15 $navy -Bold
      $null=Txt $s 'Automated, isolated evidence. Actual deployment and real email need separate rehearsal.' 63 455 830 17 11 $muted
      Footer $s $i
    }else{
      $s.Background.Fill.ForeColor.RGB=$navy
      $null=Txt $s 'THE MATRIX / PROJECT IMPACT' 48 39 840 22 10 $sand -Bold
      $null=Txt $s 'Less friction.' 45 108 867 72 54 $white -Bold
      $null=Txt $s 'More student progress.' 45 181 867 69 47 $white -Bold
      $null=Box $s 48 276 76 4 $gold
      $null=Txt $s 'Five useful workflows around one scheduling system.' 48 302 864 32 23 $blue
      $terms=@('ACCESS','RECOVERY','OPPORTUNITY','DISCOVERY','PLANNING')
      for($j=0;$j -lt 5;$j++){
        $x=48+$j*176;$null=Box $s $x 373 160 64 $navy2 $null 5
        $null=Txt $s ('0'+($j+1)) ($x+12) 383 29 21 12 $sand -Bold
        $null=Txt $s $terms[$j] ($x+12) 408 140 18 10.5 $white -Bold
      }
      $null=Txt $s 'Thank you. Let us walk through the experience.' 48 470 864 25 17 $sand
      Footer $s $i -Dark
    }
    $s.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text=$content[$i-1].notes
  }
  $dest=Join-Path $root 'The_Matrix_Sprint3_Bonus_Features.pptx'
  $deck.SaveAs($dest,24)
  $overflows=@()
  foreach($s in $deck.Slides){
    foreach($q in $s.Shapes){
      if($q.HasTextFrame -eq -1 -and $q.TextFrame2.HasText -eq -1){
        $f=$q.TextFrame2
        if($f.TextRange.BoundHeight -gt $q.Height+2 -or $f.TextRange.BoundWidth -gt $q.Width+2){$overflows+=@{slide=$s.SlideIndex;text=$f.TextRange.Text;shapeWidth=$q.Width;shapeHeight=$q.Height;boundWidth=$f.TextRange.BoundWidth;boundHeight=$f.TextRange.BoundHeight}}
      }
    }
    $s.Export((Join-Path $previews ('slide-'+$s.SlideIndex.ToString('00')+'.png')),'PNG',1920,1080)
  }
  ConvertTo-Json -InputObject @($overflows) -Depth 5 | Set-Content -LiteralPath (Join-Path $previews 'text-layout-check.json') -Encoding UTF8
  Write-Output ('Created '+$dest)
  Write-Output ('Slides: '+$deck.Slides.Count+'; text overflow candidates: '+$overflows.Count)
}finally{
  if($deck){$deck.Close();[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($deck)}
  if($app){$app.Quit();[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($app)}
  [GC]::Collect();[GC]::WaitForPendingFinalizers()
}
