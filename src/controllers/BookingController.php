<?php

require_once __DIR__ . '/../config/Session.php';
require_once __DIR__ . '/../config/Router.php';
require_once __DIR__ . '/../config/Database.php';

class BookingController {
    
    public function index() {
        Session::start();
        
        if (!Session::isLoggedIn()) {
            Router::redirect('/login');
            return;
        }
        
        // Get available time slots
        $db = Database::getInstance()->getConnection();
        $stmt = $db->prepare("
            SELECT ts.*, 
                   CASE WHEN a.id IS NOT NULL THEN 1 ELSE 0 END as is_booked
            FROM time_slots ts 
            LEFT JOIN appointments a ON ts.id = a.time_slot_id 
            WHERE ts.date >= date('now') 
            AND ts.is_available = 1
            ORDER BY ts.date, ts.start_time
        ");
        $stmt->execute();
        $timeSlots = $stmt->fetchAll();
        
        Router::renderView('user/booking', [
            'title' => 'Book Appointment',
            'timeSlots' => $timeSlots
        ]);
    }
    
    public function create() {
        Session::start();
        
        if (!Session::isLoggedIn()) {
            Router::redirect('/login');
            return;
        }
        
        if ($_SERVER['REQUEST_METHOD'] === 'POST') {
            $timeSlotId = $_POST['time_slot_id'] ?? '';
            $userId = Session::getUser()['id'];
            
            if (empty($timeSlotId)) {
                Router::redirect('/book?error=invalid_slot');
                return;
            }
            
            $db = Database::getInstance()->getConnection();
            
            // Check if slot is still available
            $stmt = $db->prepare("
                SELECT ts.*, 
                       CASE WHEN a.id IS NOT NULL THEN 1 ELSE 0 END as is_booked
                FROM time_slots ts 
                LEFT JOIN appointments a ON ts.id = a.time_slot_id 
                WHERE ts.id = ? AND ts.is_available = 1
            ");
            $stmt->execute([$timeSlotId]);
            $slot = $stmt->fetch();
            
            if (!$slot || $slot['is_booked']) {
                Router::redirect('/book?error=slot_unavailable');
                return;
            }
            
            // Create appointment
            $stmt = $db->prepare("
                INSERT INTO appointments (user_id, time_slot_id, status, created_at) 
                VALUES (?, ?, 'pending', datetime('now'))
            ");
            
            if ($stmt->execute([$userId, $timeSlotId])) {
                Router::redirect('/appointments?success=1');
            } else {
                Router::redirect('/book?error=booking_failed');
            }
        }
    }
    
    public function myAppointments() {
        Session::start();
        
        if (!Session::isLoggedIn()) {
            Router::redirect('/login');
            return;
        }
        
        $userId = Session::getUser()['id'];
        $db = Database::getInstance()->getConnection();
        
        $stmt = $db->prepare("
            SELECT a.*, ts.date, ts.start_time, ts.end_time, ts.description
            FROM appointments a
            JOIN time_slots ts ON a.time_slot_id = ts.id
            WHERE a.user_id = ?
            ORDER BY ts.date DESC, ts.start_time DESC
        ");
        $stmt->execute([$userId]);
        $appointments = $stmt->fetchAll();
        
        Router::renderView('user/appointments', [
            'title' => 'My Appointments',
            'appointments' => $appointments
        ]);
    }
}
