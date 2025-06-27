<?php

// Start session
session_start();

// Include required files
require_once __DIR__ . '/../src/config/Database.php';
require_once __DIR__ . '/../src/config/Session.php';
require_once __DIR__ . '/../src/config/Router.php';

// Initialize database
Database::getInstance();

// Create router instance
$router = new Router();

// Home routes
$router->get('/', function() {
    if (Session::isLoggedIn()) {
        Router::redirect('/dashboard');
    }
    Router::renderView('home', ['title' => 'Welcome - OpenPsychologist']);
});

// Authentication routes
$router->get('/login', 'AuthController@showLogin');
$router->post('/login', 'AuthController@login');
$router->get('/register', 'AuthController@showRegister');
$router->post('/register', 'AuthController@register');
$router->get('/logout', 'AuthController@logout');

// Dashboard routes
$router->get('/dashboard', 'DashboardController@index');
$router->get('/profile', 'UserController@profile');
$router->post('/profile', 'UserController@updateProfile');

// User booking routes
$router->get('/book', 'BookingController@index');
$router->post('/book', 'BookingController@create');
$router->get('/appointments', 'BookingController@myAppointments');

// Admin routes
$router->get('/admin/timeslots', 'AdminController@timeSlots');
$router->post('/admin/timeslots', 'AdminController@createTimeSlot');
$router->get('/admin/appointments', 'AdminController@appointments');
$router->get('/admin/appointments/{id}/approve', 'AdminController@approveAppointment');
$router->get('/admin/appointments/{id}/cancel', 'AdminController@cancelAppointment');
$router->get('/admin/users', 'AdminController@users');

// Run the router
$router->run();
