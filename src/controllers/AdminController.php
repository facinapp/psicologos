<?php

require_once __DIR__ . '/../config/Session.php';
require_once __DIR__ . '/../config/Router.php';
require_once __DIR__ . '/../config/Database.php';

class AdminController {
    
    private function requireAdmin() {
        Session::start();
        
        if (!Session::isLoggedIn() || Session::getUser()['role'] !== 'admin') {
            Router::redirect('/login');
            return false;
        }
        return true;
    }
    
    public function timeSlots() {
        if (!$this->requireAdmin()) return;
        
        $db = Database::getInstance()->getConnection();
        $stmt = $db->prepare("
            SELECT ts.*, 
                   COUNT(a.id) as appointment_count
            FROM time_slots ts 
            LEFT JOIN appointments a ON ts.id = a.time_slot_id
            GROUP BY ts.id
            ORDER BY ts.date DESC, ts.start_time DESC
        ");
        $stmt->execute();
        $timeSlots = $stmt->fetchAll();
        
        Router::renderView('admin/timeslots', [
            'title' => 'Manage Time Slots',
            'timeSlots' => $timeSlots
        ]);
    }
    
    public function createTimeSlot() {
        if (!$this->requireAdmin()) return;
        
        if ($_SERVER['REQUEST_METHOD'] === 'POST') {
            $date = $_POST['date'] ?? '';
            $startTime = $_POST['start_time'] ?? '';
            $endTime = $_POST['end_time'] ?? '';
            $description = $_POST['description'] ?? '';
            
            $errors = [];
            
            if (empty($date) || empty($startTime) || empty($endTime)) {
                $errors[] = 'Date, start time, and end time are required';
            }
            
            if (strtotime($date) < strtotime('today')) {
                $errors[] = 'Cannot create time slots for past dates';
            }
            
            if (strtotime($startTime) >= strtotime($endTime)) {
                $errors[] = 'Start time must be before end time';
            }
            
            if (empty($errors)) {
                $db = Database::getInstance()->getConnection();
                $stmt = $db->prepare("
                    INSERT INTO time_slots (date, start_time, end_time, description, is_available, created_by, created_at) 
                    VALUES (?, ?, ?, ?, 1, ?, datetime('now'))
                ");
                
                $adminId = Session::getUser()['id'];
                if ($stmt->execute([$date, $startTime, $endTime, $description, $adminId])) {
                    Router::redirect('/admin/timeslots?success=1');
                } else {
                    $errors[] = 'Failed to create time slot';
                }
            }
            
            if (!empty($errors)) {
                Router::redirect('/admin/timeslots?error=' . urlencode(implode(', ', $errors)));
            }
        }
    }
    
    public function appointments() {
        if (!$this->requireAdmin()) return;
        
        $db = Database::getInstance()->getConnection();
        $stmt = $db->prepare("
            SELECT a.*, u.username, u.full_name, u.email, 
                   ts.date, ts.start_time, ts.end_time, ts.description as slot_description
            FROM appointments a
            JOIN users u ON a.user_id = u.id
            JOIN time_slots ts ON a.time_slot_id = ts.id
            ORDER BY ts.date DESC, ts.start_time DESC, a.created_at DESC
        ");
        $stmt->execute();
        $appointments = $stmt->fetchAll();
        
        Router::renderView('admin/appointments', [
            'title' => 'Manage Appointments',
            'appointments' => $appointments
        ]);
    }
    
    public function approveAppointment($id) {
        if (!$this->requireAdmin()) return;
        
        if ($id) {
            $db = Database::getInstance()->getConnection();
            $stmt = $db->prepare("UPDATE appointments SET status = 'approved' WHERE id = ?");
            $stmt->execute([$id]);
        }
        
        Router::redirect('/admin/appointments');
    }
    
    public function cancelAppointment($id) {
        if (!$this->requireAdmin()) return;
        
        if ($id) {
            $db = Database::getInstance()->getConnection();
            $stmt = $db->prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?");
            $stmt->execute([$id]);
        }
        
        Router::redirect('/admin/appointments');
    }
    
    public function users() {
        if (!$this->requireAdmin()) return;
        
        $db = Database::getInstance()->getConnection();
        $stmt = $db->prepare("
            SELECT u.*, 
                   COUNT(a.id) as appointment_count
            FROM users u 
            LEFT JOIN appointments a ON u.id = a.user_id
            WHERE u.role = 'user'
            GROUP BY u.id
            ORDER BY u.created_at DESC
        ");
        $stmt->execute();
        $users = $stmt->fetchAll();
        
        Router::renderView('admin/users', [
            'title' => 'Manage Users',
            'users' => $users
        ]);
    }
}
