# 人脸模型 / Face models

插件不附带预训练权重，包括默认的 `buffalo_s`。请在插件设置中选择模型及下载源，下载检测和识别两个 ONNX 文件。支持 Hugging Face 与所选镜像；下载完成后进行 SHA-256 校验，并保存在插件 WebView 的 IndexedDB。模型推理从缓存读取，手动把权重放在此目录不会完成安装。

构建工具会复制 `public/` 下的文件；请勿把私有权重留在这里或与插件一起分发。随包提供的 ONNX WebAssembly 运行时不是模型权重。清除当前资源库的人脸索引不等于清除已下载的模型。

InsightFace 预训练权重不属于插件的 MIT 源码许可，仅限非商业研究用途；重新分发或其他用途须另行取得相应许可。参见 [InsightFace 许可说明](https://github.com/deepinsight/insightface#license)。
