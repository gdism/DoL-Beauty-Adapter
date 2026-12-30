# 第三方依赖

| 包 | 固定版本 | 来源 | 许可原文 |
|---|---|---|---|
| JSZip | 3.10.1 | https://github.com/Stuk/jszip/tree/v3.10.1 | vendor/jszip/LICENSE.markdown（MIT/GPLv3双许可） |
| pngjs | 7.0.0 | https://github.com/pngjs/pngjs/tree/v7.0.0 | vendor/pngjs/LICENSE（MIT） |
| JSON5 | 2.2.3 | https://registry.npmjs.org/json5/-/json5-2.2.3.tgz | vendor/json5/LICENSE.md（MIT） |
| Acorn（仅离线源码分析） | 8.15.0 | https://registry.npmjs.org/acorn/-/acorn-8.15.0.tgz | vendor/acorn/LICENSE（MIT） |

vendor/SOURCES.json 保留所用文件摘要。JSON5压缩包额外核验registry SHA512完整性。产品包包含上述三份许可，不依赖运行时网络下载。

BSA、ImageLoaderHook、TweeReplacer和ModLoader为宿主提供的可选/必需接口，不把它们的程序或游戏源码打进本管理器包。公开源码审阅包不包含原美化、游戏及测试玩家数据。

## 可选离线扫描依赖

全img自动扫描工具使用外部Python包Pillow12.3.0，已核对该版本安装元数据的许可证标识为MIT-CMU；项目来源：https://github.com/python-pillow/Pillow 。本项目未打包或重新分发Pillow，使用者通过自有Python环境提供该依赖。原有浏览器产品构建和Node测试不依赖Pillow。

Acorn固定版本及文件摘要记录于SOURCES.json；仅随离线源码工具分发，不进入浏览器产品包，不执行待分析的游戏或Mod源码。
