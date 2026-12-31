# MoPhotos

给 Pixcall 的照片浏览插件：在素材库之上按时间、地点、人物翻照片，像手机相册一样。

A photo browsing plugin for Pixcall: browse your library by time, place and people, like a phone gallery.

## 功能

- **照片**：按拍摄日期排列，右侧年份栏快速跳转
- **探索**：人物、地点、那年今日、图库预览
- **地图**：照片落在地图上，聚合显示；地图来源可选高德或 OpenStreetMap
- **人物**：本机人脸识别自动分组，可命名、合并
- **自动扫描**：切换文件夹后只扫描新照片，位置和人脸都增量更新

## 使用

1. 在 Pixcall 打开 MoPhotos，授权当前资源库根目录（每次打开需重新授权）
2. 第一次使用点「初始化」，选中插件自带的 `bootstrap.zip`（每个库一次）
3. 设置里选择相册文件夹，之后自动扫描

原图只读，不会被修改。位置、人脸和分组数据保存在当前资源库本地，识别在本机执行。高德地图需填自己的 Key；OpenStreetMap 无需 Key。

详细介绍：https://onemo.net/blog/p/mophotos

## 开发

```sh
npm ci
npm run build   # 产物在 dist/，从 dist/manifest.json 加载
npm test
```

个人自用工具，迭代中。建议先在测试库使用。
