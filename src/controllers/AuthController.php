<?php

require_once __DIR__ . '/../models/User.php';
require_once __DIR__ . '/../config/Session.php';
require_once __DIR__ . '/../config/Router.php';

class AuthController {
    private $userModel;
    
    public function __construct() {
        $this->userModel = new User();
    }
    
    public function showLogin() {
        if (Session::isLoggedIn()) {
            Router::redirect('/dashboard');
        }
        
        Router::renderView('auth/login', ['title' => 'Login - OpenPsychologist']);
    }
    
    public function login() {
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
            Router::redirect('/login');
        }
        
        $email = $_POST['email'] ?? '';
        $password = $_POST['password'] ?? '';
        
        // Validation
        $errors = [];
        
        if (empty($email)) {
            $errors[] = 'Email is required';
        }
        
        if (empty($password)) {
            $errors[] = 'Password is required';
        }
        
        if (!empty($errors)) {
            Router::renderView('auth/login', [
                'title' => 'Login - OpenPsychologist',
                'errors' => $errors,
                'email' => $email
            ]);
            return;
        }
        
        // Authenticate user
        $user = $this->userModel->authenticate($email, $password);
        
        if ($user) {
            Session::setUser($user);
            Router::setFlash('Welcome back, ' . $user['full_name'] . '!', 'success');
            Router::redirect('/dashboard');
        } else {
            Router::renderView('auth/login', [
                'title' => 'Login - OpenPsychologist',
                'errors' => ['Invalid email or password'],
                'email' => $email
            ]);
        }
    }
    
    public function showRegister() {
        if (Session::isLoggedIn()) {
            Router::redirect('/dashboard');
        }
        
        Router::renderView('auth/register', ['title' => 'Register - OpenPsychologist']);
    }
    
    public function register() {
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
            Router::redirect('/register');
        }
        
        $username = $_POST['username'] ?? '';
        $email = $_POST['email'] ?? '';
        $password = $_POST['password'] ?? '';
        $confirmPassword = $_POST['confirm_password'] ?? '';
        $fullName = $_POST['full_name'] ?? '';
        
        // Validation
        $errors = [];
        
        if (empty($username)) {
            $errors[] = 'Username is required';
        } elseif (strlen($username) < 3) {
            $errors[] = 'Username must be at least 3 characters';
        } elseif ($this->userModel->usernameExists($username)) {
            $errors[] = 'Username already exists';
        }
        
        if (empty($email)) {
            $errors[] = 'Email is required';
        } elseif (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $errors[] = 'Invalid email format';
        } elseif ($this->userModel->emailExists($email)) {
            $errors[] = 'Email already exists';
        }
        
        if (empty($password)) {
            $errors[] = 'Password is required';
        } elseif (strlen($password) < 6) {
            $errors[] = 'Password must be at least 6 characters';
        }
        
        if ($password !== $confirmPassword) {
            $errors[] = 'Passwords do not match';
        }
        
        if (empty($fullName)) {
            $errors[] = 'Full name is required';
        }
        
        if (!empty($errors)) {
            Router::renderView('auth/register', [
                'title' => 'Register - OpenPsychologist',
                'errors' => $errors,
                'username' => $username,
                'email' => $email,
                'full_name' => $fullName
            ]);
            return;
        }
        
        // Create user
        $userData = [
            'username' => $username,
            'email' => $email,
            'password' => $password,
            'full_name' => $fullName,
            'role' => 'user'
        ];
        
        if ($this->userModel->create($userData)) {
            Router::setFlash('Account created successfully! You can now log in.', 'success');
            Router::redirect('/login');
        } else {
            Router::renderView('auth/register', [
                'title' => 'Register - OpenPsychologist',
                'errors' => ['Failed to create account. Please try again.'],
                'username' => $username,
                'email' => $email,
                'full_name' => $fullName
            ]);
        }
    }
    
    public function logout() {
        Session::start();
        Session::destroy();
        Router::setFlash('You have been logged out successfully.', 'success');
        Router::redirect('/');
    }
}
