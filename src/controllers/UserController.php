<?php

require_once __DIR__ . '/../config/Session.php';
require_once __DIR__ . '/../config/Router.php';
require_once __DIR__ . '/../models/User.php';

class UserController {
    
    public function profile() {
        Session::start();
        
        if (!Session::isLoggedIn()) {
            Router::redirect('/login');
            return;
        }
        
        $user = Session::getUser();
        
        Router::renderView('user/profile', [
            'title' => 'My Profile',
            'user' => $user
        ]);
    }
    
    public function updateProfile() {
        Session::start();
        
        if (!Session::isLoggedIn()) {
            Router::redirect('/login');
            return;
        }
        
        if ($_SERVER['REQUEST_METHOD'] === 'POST') {
            $userId = Session::getUser()['id'];
            $fullName = trim($_POST['full_name'] ?? '');
            $email = trim($_POST['email'] ?? '');
            
            $errors = [];
            
            if (empty($fullName)) {
                $errors[] = 'Full name is required';
            }
            
            if (empty($email) || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
                $errors[] = 'Valid email is required';
            }
            
            if (empty($errors)) {
                $userModel = new User();
                if ($userModel->updateProfile($userId, $fullName, $email)) {
                    // Update session data
                    $updatedUser = $userModel->findById($userId);
                    Session::setUser($updatedUser);
                    
                    Router::redirect('/profile?success=1');
                } else {
                    $errors[] = 'Failed to update profile';
                }
            }
            
            Router::renderView('user/profile', [
                'title' => 'My Profile',
                'user' => Session::getUser(),
                'errors' => $errors
            ]);
        }
    }
}
