<?php

require_once __DIR__ . '/../config/Session.php';
require_once __DIR__ . '/../config/Router.php';

class DashboardController {
    
    public function index() {
        Session::start();
        
        if (!Session::isLoggedIn()) {
            Router::redirect('/login');
            return;
        }
        
        $user = Session::getUser();
        
        // Redirect based on user role
        if ($user['role'] === 'admin') {
            Router::renderView('admin/dashboard', [
                'title' => 'Admin Dashboard',
                'user' => $user
            ]);
        } else {
            Router::renderView('user/dashboard', [
                'title' => 'My Dashboard',
                'user' => $user
            ]);
        }
    }
}
