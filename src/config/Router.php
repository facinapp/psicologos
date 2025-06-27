<?php

class Router {
    private $routes = [];
    
    public function addRoute($method, $path, $handler) {
        $this->routes[] = [
            'method' => strtoupper($method),
            'path' => $path,
            'handler' => $handler
        ];
    }
    
    public function get($path, $handler) {
        $this->addRoute('GET', $path, $handler);
    }
    
    public function post($path, $handler) {
        $this->addRoute('POST', $path, $handler);
    }
    
    public function run() {
        $requestMethod = $_SERVER['REQUEST_METHOD'];
        $requestPath = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
        
        foreach ($this->routes as $route) {
            if ($route['method'] === $requestMethod && $this->matchPath($route['path'], $requestPath)) {
                $params = $this->extractParams($route['path'], $requestPath);
                return $this->callHandler($route['handler'], $params);
            }
        }
        
        // 404 - Route not found
        $this->render404();
    }
    
    private function matchPath($routePath, $requestPath) {
        // Convert route path to regex pattern
        $pattern = preg_replace('/\{[^}]+\}/', '([^/]+)', $routePath);
        $pattern = '#^' . $pattern . '$#';
        
        return preg_match($pattern, $requestPath);
    }
    
    private function extractParams($routePath, $requestPath) {
        $routeParts = explode('/', trim($routePath, '/'));
        $requestParts = explode('/', trim($requestPath, '/'));
        
        $params = [];
        
        for ($i = 0; $i < count($routeParts); $i++) {
            if (isset($routeParts[$i]) && preg_match('/\{([^}]+)\}/', $routeParts[$i], $matches)) {
                $paramName = $matches[1];
                $params[$paramName] = $requestParts[$i] ?? null;
            }
        }
        
        return $params;
    }
    
    private function callHandler($handler, $params) {
        if (is_string($handler)) {
            // Extract controller and method
            $parts = explode('@', $handler);
            if (count($parts) === 2) {
                $controllerClass = $parts[0];
                $method = $parts[1];
                
                // Include controller file
                require_once __DIR__ . '/../controllers/' . $controllerClass . '.php';
                
                if (class_exists($controllerClass)) {
                    $controller = new $controllerClass();
                    if (method_exists($controller, $method)) {
                        return call_user_func_array([$controller, $method], $params);
                    }
                }
            }
        } elseif (is_callable($handler)) {
            return call_user_func_array($handler, $params);
        }
        
        $this->render404();
    }
    
    private function render404() {
        http_response_code(404);
        $this->renderView('404', ['title' => '404 - Page Not Found']);
        exit();
    }
    
    public static function renderView($view, $data = []) {
        extract($data);
        
        ob_start();
        include __DIR__ . '/../views/' . $view . '.php';
        $content = ob_get_clean();
        
        include __DIR__ . '/../views/layout.php';
    }
    
    public static function redirect($path) {
        header('Location: ' . $path);
        exit();
    }
    
    public static function setFlash($message, $type = 'info') {
        Session::set('flash_message', $message);
        Session::set('flash_type', $type);
    }
}
