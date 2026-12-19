<script setup>
// 隐私政策：如实描述本应用的数据行为（本地优先运行，可选云同步；联网功能按需请求第三方）
import Icon from '../components/Icon.vue'
import { APP_INFO } from '../lib/model.js'
</script>

<template>
  <div class="page wide">
    <div class="glass card">
      <div class="row" style="gap:10px">
        <span class="avatar" style="background:var(--eo-chip);color:var(--eo-primary-deep)"><Icon name="shield" :size="22" /></span>
        <div style="font-weight:800;font-size:17px">隐私政策</div>
      </div>
      <div class="muted" style="font-size:12px;margin-top:4px">更新于 2026-12-19 · 适用版本 v{{ APP_INFO.version }}（Web 端）</div>
    </div>

    <div class="glass card">
      <div style="font-weight:700;margin-bottom:6px">一句话总结</div>
      <div style="font-size:14px;line-height:1.8">地球Online 是一个<b>本地优先</b>的个人生活记录应用：不登录也能完整使用，<b>没有埋点统计</b>，你的记录默认只存在于这台设备的浏览器中。你可以<b>可选地</b>登录自建云账号或配置 WebDAV 实现多端同步；只有当你<b>主动</b>使用需要联网的功能（云同步、在线检索、地图、AI、Steam 等）时，才会向对应的第三方服务发起请求，且这些请求与你填写的第三方凭据或账号直接相关。</div>
    </div>

    <div class="glass card">
      <div style="font-weight:700;margin-bottom:6px">一、本地数据存储</div>
      <ul class="plist">
        <li>所有记录（任务 / 笔记 / 相册 / 足迹 / 记账 / 成就等）保存在本机 <b>IndexedDB</b>，偏好设置（主题、壁纸、外观参数）保存在本机 <b>localStorage</b>。</li>
        <li>这些数据<b>默认不会</b>自动上传到任何服务器，也不会与你的身份信息关联；仅当你主动登录云账号或启用 WebDAV 同步时，才会按第四节说明上传同步副本。</li>
        <li>画布与空间数据（节点、连线、绘画、卡片布局、空间层级）同样保存在本机 localStorage，默认不上传，仅在云同步 / WebDAV 推送时随同步数据上传；插件代码与插件清单亦仅存于本机。</li>
        <li>清除浏览器站点数据 = 永久删除本机全部数据，请先在「设置 → 导出备份」做好备份。</li>
        <li>「回收站」中的删除项保留 30 天，到期自动清除；「清空全部数据」会立即抹除本机所有记录。</li>
      </ul>
    </div>

    <div class="glass card">
      <div style="font-weight:700;margin-bottom:6px">二、桌面级交互的数据行为</div>
      <div style="font-size:14px;line-height:1.8;margin-bottom:8px">Web 端引入桌面级生产力交互。以下能力<b>全部在本机运行</b>，仅在你主动触发时才会读取或写出本机数据。</div>
      <ul class="plist">
        <li><b>自定义右键菜单</b>：仅在页面内拦截右键并渲染菜单项，用于新建任务 / 笔记 / 记账等快捷动作。在「设置 → 桌面与交互」中<b>关闭该开关后，浏览器原生右键菜单会原样放行</b>，应用不再拦截任何右键事件。</li>
        <li><b>全局拖拽上传</b>：拖入的文件由浏览器读取为本地 Blob / DataURL，<b>仅保存在本机</b>（图片入相册、文档入收藏）。应用不会把拖入内容上传到任何服务器，除非你同时启用了 WebDAV 推送或登录云账号同步。</li>
        <li><b>剪贴板智能监听</b>：切回页面时浏览器会请求读取剪贴板内容（需你在弹出的权限提示中授权）。读取到的文本 / 图片 / 链接仅用于在右下角提示"是否孵化"，<b>不会自动写入</b>，需你点击确认后才生成本机笔记 / 相册 / 收藏。此开关同样可在设置中关闭。</li>
        <li><b>系统通知</b>：应用使用浏览器 Web Notifications API 在后台提示任务到期。通知内容由你的本地任务数据生成，<b>不经过任何服务器</b>；你需要在浏览器中授予通知权限，拒绝后该功能静默停用。</li>
        <li><b>静态网页导出</b>：导出的 HTML 文件完全由本机 DOM 序列化生成，包含你选择导出的数据快照。该文件一旦保存到本地或分享给他人，<b>其内容脱离本应用的隐私控制</b>，请自行确认分享范围。</li>
      </ul>
    </div>

    <div class="glass card">
      <div style="font-weight:700;margin-bottom:6px">三、插件沙箱隔离</div>
      <div style="font-size:14px;line-height:1.8;margin-bottom:8px">「插件中心」允许你安装自定义插件。插件代码<b>永远不会与主程序共享同一个执行上下文</b>：它在受限沙箱中运行，只能通过显式授权的 API 与本应用交互。</div>
      <ul class="plist">
        <li><b>本地 JS 插件</b>：在 <b>Proxy 沙箱</b>中执行，沙箱显式屏蔽 <code>window</code>、<code>document</code>、<code>localStorage</code>、<code>sessionStorage</code>、<code>indexedDB</code> 等直写入口，插件<b>无法直接读写你的任何本地数据</b>。</li>
        <li><b>插件可访问的数据</b>：仅限你在安装时逐项勾选授权的类别（如「读取任务列表」「写入笔记」），授权记录随插件清单<b>保存在本机</b>，可随时在插件中心收回。</li>
        <li><b>URL 插件</b>：运行在 <code>iframe sandbox</code>（仅 <code>allow-scripts</code>）中，与主页面完全隔离，无法访问同源 DOM、Cookie 或本地存储，只能通过受限的桥接消息与本应用通信。</li>
        <li><b>崩溃隔离</b>：插件抛出的异常或陷入死循环<b>不会导致主程序崩溃</b>，主程序数据与界面不受影响；你可以随时停用或卸载插件。</li>
        <li><b>插件代码的存放</b>：本地插件的代码本体仅存于本机浏览器存储的独立键，<b>不会写入应用备份文件、不会随 WebDAV / 云同步上传</b>；同步与备份的仅是插件的清单与授权元数据。</li>
        <li><b>插件清单导出 / 导入</b>：导出 <code>eo-plugins.json</code> 时，<b>本地插件的代码会一并写入该文件</b>；请把它当作可能包含可执行代码的普通文件保管与分享。导入他人提供的清单，等同于<b>信任并将在沙箱中运行其中的代码</b>，请只导入来源可信的清单。</li>
        <li><b>发现页与示例插件</b>：「发现」页<b>不内置示例插件</b>；你可以订阅自己填写的社区清单地址（浏览器会直接向该地址拉取清单内容）、从本地导入清单或自行编写插件，插件编辑器提供「插入示例插件」作为编写参考。请只订阅与导入来源可信的清单。</li>
      </ul>
    </div>

    <div class="glass card">
      <div style="font-weight:700;margin-bottom:6px">四、第三方服务与数据处理规范</div>
      <div style="font-size:14px;line-height:1.8;margin-bottom:8px">下列第三方服务仅在你<b>主动触发</b>或登录后才会被调用。我们不会把你的生活数据、身份信息或凭据出售、共享给它们，也不会在后台静默调用与你无关的服务。</div>
      <ul class="plist">
        <li><b>高德地图 API（AMap）</b>：用于「足迹」页的地图渲染与地点搜索。调用时浏览器会向高德服务发起请求，携带你的<b>公网 IP</b>与<b>你主动输入的搜索关键词</b>；地图 SDK 会在本机产生会话标识（如 sessionId、定位相关标识）用于地图交互。足迹坐标本身（名称、日期、经纬度）<b>仅保存在本机</b>，不会提交给高德（启用同步时随同步数据上传）。地图 Key 由你在设置中自行配置，我们不代为托管。</li>
        <li><b>地图底图与天气</b>：足迹地图与地图墙的底图会按你选择的图源向高德、Esri ArcGIS（世界街道图）或 OpenStreetMap 请求瓦片；天气卡会把你设定的城市或定位坐标发送至 Open-Meteo（天气与空气质量），定位时使用浏览器定位能力与 BigDataCloud 逆地理编码。上述请求会暴露你的公网 IP 与所查看的区域 / 坐标，结果仅缓存于本机。</li>
        <li><b>大模型 API（OpenAI 兼容接口）</b>：用于「AI 中枢」与主页速览的意图识别。请求时，<b>你输入的文本内容</b>会发送至你在「设置 → AI 对话」中填写的 Base URL；API Key 保存在本机，仅作为鉴权头随请求发送到该地址。若你填写的是第三方服务商的地址，则该服务商的数据处理规则同时适用，请自行选择可信赖的服务方。注意：已保存的 AI 配置在 WebDAV / 云同步时会随完整数据携带；手动导出备份默认已去除 API Key，可在导出时勾选包含。</li>
        <li><b>Steam API（Valve）</b>：用于「Steam 游戏库」拉取游戏列表。仅在你填写 SteamID / API Key 并点击拉取时发起请求，携带你填写的 <b>SteamID 与 API Key</b>；返回的游戏库数据缓存在本机。你也可以配置自建代理地址，此时数据流向由该代理决定。已保存的 Steam 配置在 WebDAV / 云同步时会随完整数据携带；手动导出备份默认已去除 API Key，可在导出时勾选包含。</li>
        <li><b>云账号与云同步（可选，腾讯云 CloudBase 自建服务）</b>：仅在你自己选择注册 / 登录云账号后启用。注册与登录使用<b>邮箱 + 密码</b>，邮箱验证与找回密码会向你的邮箱发送 6 位验证码；登录凭证与账号信息保存在本机 localStorage（<code>eo_cloud_cfg_v1</code>），默认服务地址为 <code>https://earthonline-d6g4gdqln67ca31a0.service.tcloudbase.com</code>（本地开发环境为 <code>http://localhost:8787</code>，概览页可自行修改服务地址）。登录后每 10 分钟或切回前台时自动同步，上传你的完整应用数据与画布存档（按当前档案分片），采用主键合并语义；退出登录即停止同步。云端数据由该服务按你的账号隔离保管。</li>
        <li><b>在线内容检索（音乐 / 书目 / 影视 / 游戏）</b>：在线检索与封面补全会按你输入的检索词向相应公开目录服务发起查询——音乐使用 Audius（<code>api.audius.co</code>）与 iTunes Search；网易云歌单链接会通过第三方 Meting 公共镜像（<code>api.injahow.cn</code> / <code>api.i-meto.com</code> / <code>api.moeyao.cn</code>）解析并缓存歌单于本机；书籍、影视、游戏检索使用 iTunes Search、Open Library、Google Books、TMDB、TVMaze、Jikan、Kitsu、Bangumi、CheapShark 等公开接口；封面图片可能经公共图片代理加载。你输入的检索词会发送给对应服务，但不会附带你的本地记录。</li>
        <li><b>链接元数据解析</b>：在背包 / 收藏导入链接或补全封面时，应用会把该公开链接发送至同源的 <code>/api/product-meta</code> 解析服务（本地由 <code>server/linkMeta.mjs</code> 提供，线上由云端同路径函数承接），仅读取公开页面的标题、描述与封面图，不登录、不提交你的其他数据。</li>
        <li><b>WebDAV 服务器（加密同步）</b>：用于备份与跨端同步。同步通道应使用 <b>HTTPS 加密传输</b>（地址以 <code>https://</code> 开头），传输中的备份内容由 TLS 加密保护；请务必为你自建的 WebDAV 服务器启用 HTTPS，并配合服务器端的存储加密（如 WebDAV 服务商的静态加密、磁盘加密或应用层密码保护）。请求会携带你在设置中填写的服务器地址与账号密码，以及你主动上传的完整数据备份（包含应用数据、插件清单与画布快照）；<b>账号与密码仅保存在本机 localStorage，不会写入备份内容</b>，地球Online 不会在你的服务器之外额外留存任何副本。</li>
        <li><b>导出备份与同步携带的内容</b>：手动导出备份（明文 JSON 或由你设置的密码在本机加密的备份）默认会<b>去除 AI / Steam API Key</b>（其余配置、插件清单与完整数据保留），并可在「设置 → 数据」勾选「导出时包含 AI / Steam 凭据」以保留 Key 方便换机恢复；未勾选时备份文件不含凭据，但其余内容仍属于个人敏感数据，请妥善保管。WebDAV 推送与云同步为便于多端直接使用，仍会携带完整应用数据（包含已填写的 AI / Steam API Key 等配置与插件清单），请只在可信的服务器与云账号中使用。</li>
        <li><b>静态资源与 PWA</b>：应用为纯静态站点，图标、脚本等资源从发布方托管地址加载，这是一次普通的网络请求，会暴露你的 IP 与浏览器信息给托管方（如同访问任何网站）。</li>
      </ul>
    </div>

    <div class="glass card">
      <div style="font-weight:700;margin-bottom:6px">五、你的控制权</div>
      <ul class="plist">
        <li>所有第三方功能均可<b>随时不填凭据、不启用</b>；不登录云账号、不配置同步时即保持纯本地离线可用。</li>
        <li>凭据（AI Key、Steam Key、WebDAV 密码、云账号登录凭证）保存在本机，可随时在设置中清空，或退出云账号登录。</li>
        <li>导出备份默认不含 AI / Steam 凭据，需要保留 Key 换机恢复时可在导出前勾选包含；WebDAV 与云同步仍会携带完整配置，请仅在可信渠道使用。</li>
        <li>你可以通过浏览器设置清除站点数据、撤销授权或使用隐私模式运行。</li>
      </ul>
    </div>

    <div class="glass card">
      <div style="font-weight:700;margin-bottom:6px">六、我们不会做什么</div>
      <ul class="plist">
        <li>不主动上传、不收集、不出售你的任何个人生活数据。</li>
        <li>无第三方统计 SDK、无广告、无追踪器、无用户画像。</li>
        <li>不读取与本应用无关的本地文件、剪贴板历史或通讯录。</li>
        <li>不向任何第三方提供你的凭据用于其自有目的。</li>
        <li>WebDAV 同步仅在你<b>主动触发</b>时发生（支持切后台自动推送，可随时在设置中关闭该行为）；云同步仅在你登录云账号后发生（每 10 分钟或切回前台自动同步，退出登录即停止）。</li>
      </ul>
    </div>

    <div class="glass card">
      <div style="font-weight:700;margin-bottom:6px">七、未成年人</div>
      <div style="font-size:14px;line-height:1.8">本应用不面向 13 周岁以下儿童设计，也不会主动收集个人信息。若你不满相关法定年龄，请在监护人陪同下使用。</div>
    </div>

    <div class="glass card">
      <div style="font-weight:700;margin-bottom:6px">八、政策变更</div>
      <div style="font-size:14px;line-height:1.8">本政策如有更新，会在「设置 → 关于 → 更新日志」中同步说明版本与日期。政策变更不会追溯影响已保存在本机的数据。</div>
    </div>

    <div class="glass card">
      <div style="font-weight:700;margin-bottom:6px">九、相关条款</div>
      <div style="font-size:14px;line-height:1.8">使用本应用前，请同时阅读<button class="chip" style="margin:0 4px" @click="$router.push('/terms')">用户协议与免责声明</button>。该页面说明软件许可、数据保管责任、插件与第三方服务的使用边界及免责范围。</div>
    </div>
  </div>
</template>

<style scoped>
.plist { margin: 0; padding-left: 18px; font-size: 14px; line-height: 1.9; }
.plist li { margin-bottom: 6px; }
.plist code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12.5px; padding: 1px 6px; border-radius: 7px;
  background: var(--eo-chip); color: var(--eo-primary-deep);
  border: 1px solid var(--eo-glass-border); white-space: nowrap;
}
</style>
