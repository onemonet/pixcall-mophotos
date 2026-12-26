param(
  [string]$Destination = (Join-Path (Split-Path $PSScriptRoot -Parent) 'public\models')
)
$ErrorActionPreference='Stop'
New-Item -ItemType Directory -Force -Path $Destination | Out-Null
# Direct model artifacts used by Lap (Buffalo-S). Separate non-commercial
# research model license: do not redistribute them with the MIT plugin source.
$revision='4e1f33d3fe0e50a0945f3a53ab94ae8977ae7ddb'
$models=@(
  @{
    Name='det_500m.onnx'
    Sha256='5e4447f50245bbd7966bd6c0fa52938c61474a04ec7def48753668a9d8b4ea3a'
  },
  @{
    Name='w600k_mbf.onnx'
    Sha256='9cc6e4a75f0e2bf0b1aed94578f144d15175f357bdc05e815e5c4a02b319eb4f'
  }
)
foreach($model in $models){
  $target=Join-Path $Destination $model.Name
  if(Test-Path $target){
    $digest=(Get-FileHash -Path $target -Algorithm SHA256).Hash.ToLowerInvariant()
    if($digest -eq $model.Sha256){
      Write-Host ('已有有效模型：'+$model.Name)
      continue
    }
  }
  $url="https://huggingface.co/deepghs/insightface/resolve/$revision/buffalo_s/$($model.Name)?download=true"
  $partial="$target.partial"
  try {
    Write-Host ('正在下载 '+$model.Name+'（仅保存至 '+$Destination+'）')
    Invoke-WebRequest -Uri $url -OutFile $partial -MaximumRedirection 10
    $digest=(Get-FileHash -Path $partial -Algorithm SHA256).Hash.ToLowerInvariant()
    if($digest -ne $model.Sha256){throw "SHA256 校验失败：$($model.Name)"}
    Move-Item -Path $partial -Destination $target -Force
  } finally {
    if(Test-Path $partial){Remove-Item -Path $partial -Force}
  }
}
Write-Host ('模型准备完毕：'+$Destination)

