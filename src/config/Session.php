<?php

class Session {
    public static function start() {
        if (session_status() === PHP_SESSION_NONE) {
            session_start();
        }
    }
    
    public static function set($key, $value) {
        self::start();
        $_SESSION[$key] = $value;
    }
    
    public static function get($key, $default = null) {
        self::start();
        return $_SESSION[$key] ?? $default;
    }
    
    public static function has($key) {
        self::start();
        return isset($_SESSION[$key]);
    }
    
    public static function remove($key) {
        self::start();
        unset($_SESSION[$key]);
    }
    
    public static function destroy() {
        self::start();
        session_destroy();
    }
    
    public static function isLoggedIn() {
        return self::has('user_id');
    }
    
    public static function getUser() {
        if (!self::isLoggedIn()) {
            return null;
        }
        
        return [
            'id' => self::get('user_id'),
            'username' => self::get('username'),
            'email' => self::get('email'),
            'full_name' => self::get('full_name'),
            'role' => self::get('role'),
            'created_at' => self::get('created_at'),
            'updated_at' => self::get('updated_at')
        ];
    }
    
    public static function setUser($user) {
        self::start();
        self::set('user_id', $user['id']);
        self::set('username', $user['username']);
        self::set('email', $user['email']);
        self::set('full_name', $user['full_name']);
        self::set('role', $user['role']);
        self::set('created_at', $user['created_at'] ?? null);
        self::set('updated_at', $user['updated_at'] ?? null);
    }
    
    public static function isAdmin() {
        return self::isLoggedIn() && self::get('role') === 'admin';
    }
    
    public static function requireAuth() {
        if (!self::isLoggedIn()) {
            header('Location: /login');
            exit();
        }
    }
    
    public static function requireAdmin() {
        self::requireAuth();
        if (!self::isAdmin()) {
            header('Location: /dashboard');
            exit();
        }
    }
}
