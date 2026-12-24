package main

import (
	"embed"
	"log"
	"net/http"
	"strings"

	"annoti/internal/localres"

	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

// localResMiddleware 把 /local/ 请求交给本地资源端点，其余交还给 Wails
// 默认资源服务器（内嵌前端构建产物 / 开发代理 / SPA 回退）。
// v2 的 AssetServer.Handler 是未命中时 fallthrough；v3 的自定义 Handler 会
// 接管整个资源服务器，这里用中间件保留 Wails 的默认行为，只旁路 /local/。
func localResMiddleware(next http.Handler) http.Handler {
	handler := localres.Handler()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, localres.Prefix) {
			handler.ServeHTTP(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func main() {
	svc := NewApp()

	app := application.New(application.Options{
		Name:        "Annoti",
		Description: "本地文档批注工具",
		Services: []application.Service{
			application.NewService(svc),
		},
		Assets: application.AssetOptions{
			Handler:    application.AssetFileServerFS(assets),
			Middleware: localResMiddleware,
		},
	})
	svc.setApp(app)

	if err := app.Run(); err != nil {
		log.Fatalf("Annoti 启动失败: %v", err)
	}
}
